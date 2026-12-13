import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const workspace = fileURLToPath(new URL('.', import.meta.url));
const backend = join(workspace, 'backend');
const dataRoot = process.env.LENLY_DEMO_DIR || join(process.env.LOCALAPPDATA, 'LenlyDemo', 'b591cda');
const cluster = join(dataRoot, 'postgres');
const database = 'lenly_m4_review';
const databaseUser = 'lenly_demo';
const checking = process.argv.includes('--check');

function findPostgres() {
    const root = join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    const installed = existsSync(root)
        ? readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
            .map(version => join(root, version, 'bin'))
        : [];
    const preferred = process.env.LENLY_POSTGRES_BIN;
    const folders = [preferred, ...installed, ...(process.env.PATH ?? '').split(';')];
    const bin = folders.find(folder => folder && existsSync(join(folder, 'initdb.exe'))
        && existsSync(join(folder, 'pg_ctl.exe')) && existsSync(join(folder, 'psql.exe')));
    if (!bin) throw new Error('Cần cài PostgreSQL trên Windows. Xem HUONG-DAN-CHAY.txt.');
    return bin;
}

function run(command, args, options = {}) {
    const result = spawnSync(command, args, {
        cwd: backend, stdio: 'inherit', windowsHide: true, ...options,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
        if (result.stderr) console.error(String(result.stderr).trim());
        throw new Error('Lệnh ' + command + ' không chạy được (mã ' + result.status + ').');
    }
    return result.stdout;
}

function freePort() {
    return new Promise((resolve, reject) => {
        const listener = createServer();
        listener.once('error', reject);
        listener.listen(0, '127.0.0.1', () => {
            const { port } = listener.address();
            listener.close(error => error ? reject(error) : resolve(port));
        });
    });
}

async function checkBackend(url, server) {
    for (let attempt = 0; attempt < 60; attempt += 1) {
        if (server.exitCode !== null || server.signalCode !== null) {
            throw new Error('Backend đã dừng. Xem lỗi trong cửa sổ chạy Lenly.');
        }
        try {
            const result = await fetch(url + '/health/db', { signal: AbortSignal.timeout(1000) });
            if (result.ok && (await result.json()).database === database) return;
        } catch {
            // Máy chủ vẫn đang khởi động.
        }
        await delay(350);
    }
    throw new Error('Backend chưa kết nối được database thử.');
}

async function main() {
    if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Cần Node.js 24 trở lên.');
    const pgBin = findPostgres();
    const pg = name => join(pgBin, name + '.exe');
    if (!existsSync(join(backend, 'node_modules', 'express', 'package.json'))) {
        console.log('Đang cài thư viện Node từ package-lock.json...');
        run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm.cmd ci --no-audit --no-fund']);
    }

    mkdirSync(dataRoot, { recursive: true });
    const passwordFile = join(dataRoot, 'postgres-password');
    if (!existsSync(passwordFile)) {
        writeFileSync(passwordFile, randomBytes(24).toString('hex'), { flag: 'wx' });
    }
    if (!existsSync(join(cluster, 'PG_VERSION'))) {
        run(pg('initdb'), ['-D', cluster, '-U', databaseUser, '-A', 'scram-sha-256',
            '--pwfile=' + passwordFile, '--encoding=UTF8', '--no-locale']);
    }

    const dbPort = await freePort();
    let sitePort = await freePort();
    while (sitePort === dbPort) sitePort = await freePort();
    const adminPassword = randomBytes(12).toString('hex');
    const env = {
        ...process.env, DATABASE_URL: '', PGHOST: '127.0.0.1', PGPORT: String(dbPort),
        PGUSER: databaseUser, PGDATABASE: database, PGPASSWORD: readFileSync(passwordFile, 'utf8').trim(),
        HOST: '127.0.0.1', PORT: String(sitePort), M3_SECURE_COOKIES: '0', M4_PAYMENT_MODE: 'demo',
        M3_SMTP_HOST: '', M4_PUBLIC_ORIGIN: '', M3_ADMIN_PASSWORD: adminPassword,
    };
    let pgStarted = false;
    let server;
    let stopping = false;
    const url = 'http://127.0.0.1:' + sitePort;

    function stopBackend() {
        stopping = true;
        if (server && server.exitCode === null && server.signalCode === null) server.kill();
    }

    process.once('SIGINT', stopBackend);
    process.once('SIGTERM', stopBackend);
    try {
        run(pg('pg_ctl'), ['start', '-D', cluster, '-l', join(dataRoot, 'postgres.log'),
            '-o', '-h 127.0.0.1 -p ' + dbPort, '-w'], { env });
        pgStarted = true;
        const dbExists = run(pg('psql'), ['-X', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres',
            '-c', "SELECT 1 FROM pg_database WHERE datname = 'lenly_m4_review'"],
            { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() === '1';
        if (!dbExists) run(pg('createdb'), [database], { env });
        run(process.execPath, ['scripts/init-m4-review.js', '--catalog-diy'], { env });
        if (stopping) return;
        server = spawn(process.execPath, ['server.js'], {
            cwd: backend, env, stdio: 'inherit', windowsHide: true,
        });
        const exited = new Promise((resolve, reject) => {
            server.once('exit', resolve);
            server.once('error', reject);
        });
        await Promise.race([checkBackend(url, server), exited.then(() => {
            throw new Error('Backend chưa khởi động được.');
        })]);
        if (checking) {
            const [products, gifts] = await Promise.all(['/api/products', '/api/order-flow/gift-sets'].map(async path => {
                const response = await fetch(url + path, { signal: AbortSignal.timeout(5000) });
                if (!response.ok) throw new Error('API lỗi ' + path + ' (' + response.status + ').');
                return (await response.json()).data;
            }));
            const finishedCategories = ['moc-khoa', 'thu-len', 'hoa-len', 'phu-kien'];
            const finished = products.filter(product => finishedCategories.includes(product.category)).length;
            if (products.length !== 42 || finished !== 15 || gifts.length !== 3) {
                throw new Error('Dữ liệu demo không khớp số lượng dự kiến.');
            }
            const login = await fetch(url + '/api/order-flow/admin/login', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: adminPassword }),
                signal: AbortSignal.timeout(5000),
            });
            if (!login.ok) throw new Error('Đăng nhập quản trị demo thất bại.');
            console.log('KIEM TRA DAT: 42 ma hang, 15 thanh pham, 3 bo qua mau va dang nhap admin.');
            stopBackend();
        } else {
            console.log('\nLenly: ' + url + '/products.html\nGiữ cửa sổ này mở. Nhấn Ctrl+C để dừng.');
            console.log('Quản trị demo: ' + url + '/admin-m4.html\nMật khẩu phiên này: ' + adminPassword);
            const browser = spawn(process.env.ComSpec || 'cmd.exe',
                ['/d', '/c', 'start "" "' + url + '/products.html"'],
                { detached: true, stdio: 'ignore', windowsHide: true });
            browser.on('error', () => console.log('Mở địa chỉ Lenly ở trên trong trình duyệt.'));
            browser.unref();
        }
        await exited;
    } finally {
        stopBackend();
        if (pgStarted) run(pg('pg_ctl'), ['stop', '-D', cluster, '-m', 'fast', '-w'], { env });
        process.removeListener('SIGINT', stopBackend);
        process.removeListener('SIGTERM', stopBackend);
    }
}

main().catch(error => {
    console.error('\n' + error.message);
    process.exitCode = 1;
});

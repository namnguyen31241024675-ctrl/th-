import { action, api, createForm, field, getFields, node, safeAccountRedirect } from './m4-ui.js';

const storeUrl = new URL('../', import.meta.url);

function passwordField(form, label, name, register) {
    const input = field(form, label, name, {
        type: 'password', required: '', maxlength: 128,
        ...(register ? { minlength: 10, autocomplete: 'new-password' } : { autocomplete: 'current-password' }),
    });
    const fieldLabel = input.parentElement;
    const group = node('div', null, { class: 'auth-password' });
    const toggle = node('button', 'Hiện', { type: 'button', 'aria-label': 'Hiện ' + label.toLocaleLowerCase('vi') });
    toggle.addEventListener('click', () => {
        const reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        toggle.textContent = reveal ? 'Ẩn' : 'Hiện';
        toggle.setAttribute('aria-label', toggle.textContent + ' ' + label.toLocaleLowerCase('vi'));
    });
    fieldLabel.before(group);
    group.append(fieldLabel, toggle);
}

export function renderAuthCard(container, { register = false, returnTo, onLogin } = {}) {
    const loginPage = new URL('account-m4.html', storeUrl);
    const signupPage = new URL('pages/register-m4.html', storeUrl);
    const target = safeAccountRedirect(returnTo);
    if (target) {
        loginPage.searchParams.set('returnTo', returnTo);
        signupPage.searchParams.set('returnTo', returnTo);
    }
    const heading = node('h1', register ? 'Đăng ký' : 'Đăng nhập', { id: 'auth-title' });
    const avatar = node('div', null, { class: 'auth-symbol', 'aria-hidden': 'true' });
    avatar.append(node('span', null, { class: 'account-shortcut-icon' }));
    const form = createForm(async instance => {
        const data = getFields(instance);
        if (register && data.password !== data.confirmPassword) throw new Error('Hai lần nhập mật khẩu chưa khớp.');
        const account = await api(register ? '/account/register' : '/account/login', register
            ? { name: data.name, email: data.email, phone: data.phone, password: data.password }
            : { identifier: data.identifier, password: data.password, remember: instance.elements.remember.checked });
        if (account.role === 'admin') {
            location.assign(new URL('admin-m4.html', storeUrl).href);
        } else if (target) {
            location.assign(new URL(target, storeUrl).href);
        } else if (register) {
            location.assign(loginPage.href);
        } else {
            await onLogin();
        }
    });
    if (register) {
        field(form, 'Họ và tên', 'name', { required: '', maxlength: 100, autocomplete: 'name' });
        field(form, 'Email', 'email', { type: 'email', required: '', maxlength: 254, autocomplete: 'email' });
        field(form, 'Số điện thoại (không bắt buộc)', 'phone', { type: 'tel', maxlength: 24, autocomplete: 'tel' });
    } else {
        field(form, 'Tên đăng nhập, số điện thoại hoặc email', 'identifier', {
            required: '', maxlength: 254, autocomplete: 'username',
        });
    }
    passwordField(form, 'Mật khẩu', 'password', register);
    if (register) {
        passwordField(form, 'Nhập lại mật khẩu', 'confirmPassword', true);
    } else {
        const extras = node('div', null, { class: 'auth-extras' });
        field(extras, 'Ghi nhớ đăng nhập', 'remember', { type: 'checkbox' });
        const help = node('details');
        const message = node('p', 'Để được hỗ trợ tài khoản, ');
        message.append(node('a', 'liên hệ Lenly qua Zalo', {
            href: new URL('custom-m4.html', storeUrl).href, class: 'detail-review-link',
        }));
        help.append(node('summary', 'Quên mật khẩu?'), message);
        extras.append(help);
        form.append(extras);
    }
    form.append(action(register ? 'Tạo tài khoản' : 'Đăng nhập', null, true));

    const switchPage = node('p', register ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? ');
    switchPage.append(node('a', register ? 'Đăng nhập' : 'Đăng ký', {
        href: (register ? loginPage : signupPage).href, class: 'detail-review-link',
    }));
    container.replaceChildren(avatar, heading);
    if (target?.startsWith('./checkout.html')) {
        container.append(node('p', register ? 'Tạo tài khoản để tiếp tục thanh toán.' : 'Đăng nhập để tiếp tục thanh toán.'));
    }
    container.append(form, switchPage);
    container.hidden = false;
}

const signup = document.querySelector('[data-account-signup]');
if (signup) renderAuthCard(signup, { register: true, returnTo: new URLSearchParams(location.search).get('returnTo') });

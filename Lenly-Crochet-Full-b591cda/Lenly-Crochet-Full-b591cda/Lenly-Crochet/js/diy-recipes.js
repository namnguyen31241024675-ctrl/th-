// Số lượng theo đơn vị bán chung trong catalog. Mỗi phần len là 5 g.
export const diyRecipes = {
    'KC-001': { marker: true, materials: [
        ['VT-008', 3], ['VT-001', 1], ['VT-016', 1], ['VT-003', 1, 'dùng khoảng 5 g'], ['VT-004', 1, 'dùng khoảng 0,4 m'],
    ] },
    'KC-002': { materials: [
        ['VT-009', 2], ['VT-010', 1], ['VT-016', 1],
    ] },
    'KC-003': { marker: true, materials: [
        ['VT-013', 2], ['VT-011', 1], ['VT-009', 1], ['VT-016', 1], ['VT-003', 1, 'dùng khoảng 3 g'],
    ] },
    'KC-004': { marker: true, materials: [
        ['VT-011', 3], ['VT-001', 1], ['VT-016', 1], ['VT-003', 1, 'dùng khoảng 5 g'], ['VT-004', 1, 'dùng khoảng 0,4 m'],
    ] },
    'TL-001': { marker: true, materials: [
        ['VT-001', 12], ['VT-002', 3], ['VT-003', 1, 'dùng khoảng 20 g'], ['VT-004', 1, 'dùng khoảng 1 m'],
    ] },
    'TL-002': { marker: true, materials: [
        ['VT-010', 10], ['VT-001', 3], ['VT-003', 1, 'dùng khoảng 20 g'], ['VT-004', 1, 'dùng khoảng 0,8 m'],
    ] },
    'TL-003': { marker: true, materials: [
        ['VT-010', 9], ['VT-014', 2], ['VT-003', 1, 'dùng khoảng 18 g'], ['VT-004', 1, 'dùng khoảng 0,6 m'],
    ] },
    'TL-004': { marker: true, materials: [
        ['VT-012', 6], ['VT-001', 1], ['VT-003', 1, 'dùng khoảng 10 g'], ['VT-004', 1, 'dùng khoảng 0,5 m'],
    ] },
    'HL-001': { materials: [
        ['VT-002', 3], ['VT-011', 1], ['VT-017', 1], ['VT-003', 1, 'dùng khoảng 5 g'],
    ] },
    'HL-002': { unit: 'một bó gồm ba cành', materials: [
        ['VT-002', 3], ['VT-012', 3], ['VT-001', 3], ['VT-011', 3], ['VT-017', 3],
        ['VT-003', 1, 'dùng khoảng 15 g'], ['VT-018', 1], ['VT-019', 1],
    ] },
    'HL-003': { materials: [
        ['VT-015', 3], ['VT-008', 2], ['VT-011', 2], ['VT-017', 1],
    ] },
    'HL-004': { materials: [
        ['VT-012', 2], ['VT-011', 1], ['VT-017', 1],
    ] },
    'PK-001': { colors: ['VT-012', 'VT-001'], materials: [
        ['VT-002', 4], ['VT-020', 1],
    ] },
    'PK-002': { colors: ['VT-002'], materials: [
        ['VT-009', 1], ['VT-010', 1], ['VT-021', 1],
    ] },
    'PK-003': { materials: [
        ['VT-001', 8], ['VT-012', 2, 'tính cả dây rút'],
    ] },
};

export function provinceChoices(areas) {
    const provinces = [...areas].sort((a, b) => a.province.localeCompare(b.province, 'vi'));
    return [['', 'Chọn tỉnh/thành phố'], ...provinces.map(area => [area.id, area.province])];
}

export function streetAddress(address) {
    const street = address.address;
    const normalized = street.toLocaleLowerCase('vi');
    const legacyParts = [address.ward, address.district]
        .filter(part => part && !normalized.includes(part.toLocaleLowerCase('vi')));
    return [street, ...legacyParts].join(', ');
}

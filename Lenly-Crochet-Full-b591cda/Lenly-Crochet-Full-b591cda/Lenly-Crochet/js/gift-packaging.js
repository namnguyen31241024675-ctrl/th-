export const giftPackagingRetailCategory = 'goi-qua';

export const giftPackagingGroups = [
  ['goi-qua-hop', 'Hộp quà', 'Gói cơ bản · 0 đ'],
  ['goi-qua-no', 'Nơ', 'Không chọn nơ'],
  ['goi-qua-thiep', 'Thiệp', 'Không chọn thiệp'],
];

export const isGiftPackaging = product => giftPackagingGroups.some(([category]) => product?.category === category);

import { api, field, getFields, node } from './m4-ui.js';

const ratingFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

const reviewsPath = id => '/products/' + encodeURIComponent(id) + '/reviews';
const scoreText = ({ count, average }) => `${ratingFormat.format(average)}/5 · ${count} đánh giá`;

export function productReviewUrl(productId, orderCode) {
    const url = new URL('../pages/product-reviews.html', import.meta.url);
    url.searchParams.set('id', productId);
    if (orderCode) url.searchParams.set('order', orderCode);
    return url.href;
}

export function showProductReviewLink(productId) {
    const link = document.querySelector('[data-review-link]');
    const section = document.querySelector('[data-public-reviews]');
    const summary = section.querySelector('[data-review-summary]');
    const list = section.querySelector('[data-review-list]');
    section.querySelector('[data-write-review]').href = productReviewUrl(productId);
    link.href = '#danh-gia';
    const request = Symbol();
    section.reviewRequest = request;
    link.textContent = 'Xem đánh giá';
    summary.textContent = '';
    list.replaceChildren();
    api(reviewsPath(productId)).then(result => {
        if (section.reviewRequest !== request) return;
        summary.textContent = result.count ? scoreText(result) : 'Sản phẩm chưa có đánh giá.';
        if (result.count) link.textContent = scoreText(result);
        list.replaceChildren(...result.reviews.map(review => reviewItem(review,true)));
        section.hidden = link.hidden = false;
        if (location.hash === '#danh-gia') section.scrollIntoView();
    }).catch(() => {});
}

function reviewItem(review, publicReview = false) {
    const item = node('li');
    const stars = node('span', '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating), {
        class: 'review-stars', 'aria-hidden': 'true',
    });
    item.append(stars, node('strong', publicReview ? `${review.rating}/5 · Khách đã mua` : `${review.rating}/5`),
        node('time', dateFormat.format(new Date(review.createdAt)), { datetime: review.createdAt }),
        node('p', review.comment));
    return item;
}

async function initializeProductReviews(section) {
    const params = new URLSearchParams(location.search);
    const productId = params.get('id') ?? '';
    const orderCode = params.get('order');
    const endpoint = reviewsPath(productId);
    const summary = section.querySelector('[data-review-summary]');
    const submission = section.querySelector('[data-review-submission]');
    const notice = section.querySelector('[data-review-notice]');
    const login = section.querySelector('[data-review-login]');

    function showOwnReview(review) {
        const list = node('ul', null, { class: 'review-list' });
        list.append(reviewItem(review));
        submission.replaceChildren(list);
        summary.textContent = '';
        login.hidden = true;
    }

    function reviewForm(guest) {
        const form = node('form', null, { class: 'review-form' });
        if (guest) {
            field(form, 'Mã đơn hàng', 'code', { required: '', maxlength: 22 });
            field(form, 'Email hoặc số điện thoại đặt hàng', 'contact', { required: '', maxlength: 254 });
        }
        field(form, 'Điểm đánh giá', 'rating', {
            required: '',
            choices: [['', 'Chọn số sao'], ...[5, 4, 3, 2, 1].map(
                rating => [rating, '★'.repeat(rating) + ' ' + rating + ' sao']
            )],
        });
        field(form, 'Nhận xét', 'comment', { type: 'textarea', required: '', maxlength: 500, rows: 3 });
        const button = node('button', 'Gửi đánh giá', { type: 'submit', class: 'button button-primary' });
        form.append(button);
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (button.disabled) return;
            button.disabled = true;
            notice.textContent = '';
            const data = getFields(form);
            try {
                const { review } = await api(endpoint, { ...data, rating: Number(data.rating), ...(orderCode ? { orderCode } : {}) });
                showOwnReview(review);
                notice.textContent = 'Đã gửi đánh giá của bạn.';
            } catch (error) {
                notice.textContent = error.message;
            } finally {
                button.disabled = false;
            }
        });
        return form;
    }

    async function loadOwnReview() {
        const ownEndpoint = endpoint + '/mine' + (orderCode ? '?order=' + encodeURIComponent(orderCode) : '');
        const { signedIn, canReview, review } = await api(ownEndpoint);
        submission.replaceChildren();
        login.hidden = signedIn;
        if (canReview) {
            summary.textContent = '';
            submission.append(reviewForm(false));
        } else if (review) {
            showOwnReview(review);
        } else {
            summary.textContent = signedIn ? 'Bạn có thể đánh giá sản phẩm trong đơn đã giao.'
                : 'Đăng nhập bằng tài khoản đã đặt hàng để gửi hoặc xem đánh giá của bạn.';
        }
        if (!orderCode) {
            const guest = node('details');
            guest.append(node('summary', 'Đánh giá bằng mã đơn khách vãng lai'), reviewForm(true));
            submission.append(guest);
        }
    }

    const status = document.querySelector('[data-reviews-page-status]');
    if (!/^[A-Z]{2}-[0-9]{3}$/.test(productId)) {
        status.textContent = 'Chọn một sản phẩm để xem đánh giá.';
        return;
    }
    if (orderCode !== null && !/^LENLY-[A-F0-9]{16}$/.test(orderCode)) {
        status.textContent = 'Mã đơn hàng không hợp lệ.';
        return;
    }
    try {
        const productUrl = new URL('../api/products/' + encodeURIComponent(productId), import.meta.url);
        const response = await fetch(productUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        if (response.status === 404) {
            status.textContent = 'Sản phẩm này hiện không có trong danh mục.';
            return;
        }
        if (!response.ok) throw new Error();
        const { data: product } = await response.json();
        const heading = document.querySelector('[data-review-product]');
        const photo = heading.querySelector('img');
        const productLink = heading.querySelector('a');
        productLink.textContent = product.name;
        productLink.href = '../product-detail.html?id=' + encodeURIComponent(product.id);
        if (product.image) {
            photo.src = new URL('../' + product.image, import.meta.url).href;
            photo.hidden = false;
        }
        const accountLink = document.querySelector('[data-review-sign-in]');
        const returnTo = 'pages/product-reviews.html' + new URL(productReviewUrl(productId, orderCode)).search;
        accountLink.href = '../account-m4.html?returnTo=' + encodeURIComponent(returnTo);
        if (orderCode) {
            const orderLink = document.querySelector('[data-review-order-link]');
            orderLink.href = '../account-m4.html#don-' + orderCode;
            section.querySelector('[data-review-order-nav]').hidden = false;
        }
        document.title = 'Đánh giá ' + product.name + ' | Lenly';
        heading.hidden = false;
        section.hidden = false;
        status.textContent = '';
        await loadOwnReview();
    } catch {
        if (section.hidden) status.textContent = 'Chưa tải được sản phẩm. Vui lòng thử tải lại trang.';
        else summary.textContent = 'Chưa tải được đánh giá. Vui lòng thử tải lại trang.';
    }
}

const reviewsSection = document.querySelector('[data-product-reviews]');
if (reviewsSection) initializeProductReviews(reviewsSection);

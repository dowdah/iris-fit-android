export const MAX_ITEM_QUANTITY = 99;

// Below 2^46 yuan, converting integer cents to yuan and displaying two decimals preserves each cent.
export const MAX_CART_TOTAL_CENTS = 2 ** 46 * 100 - 1;

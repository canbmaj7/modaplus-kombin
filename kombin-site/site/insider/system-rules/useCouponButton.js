const config = {
    couponInputSelector: '#coupon-code',
    couponButtonSelector: '#apply-coupon',
};

return {
    button: config.couponButtonSelector,
    buttonClick: `Insider.dom("${ config.couponButtonSelector }").click()`,
    couponInput: config.couponInputSelector,
    couponInputText: `Insider.dom("${ config.couponInputSelector }").val()`,
};

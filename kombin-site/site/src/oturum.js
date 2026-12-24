// Demo kullanıcı oturumu. Kullanıcı değişince önceki kişinin sepeti ve favorileri taşınmaz.
/** demo-users.json kaydını mağazanın kullanıcı biçimine çevirir. */
export const fromApi = (u) => ({ uuid: u.user_id, name: u.name, surname: u.surname, email: u.email, emailOptin: u.email_optin });
export const switchUser = (next) => ({ user: next ?? {}, cart: [], favs: [], coupon: {}, orders: [] });

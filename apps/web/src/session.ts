// No login in this demo: the email lives in localStorage (spec 10).
const KEY = "orders-demo-email";

export const getSavedEmail = (): string => localStorage.getItem(KEY) ?? "";
export const saveEmail = (email: string) => localStorage.setItem(KEY, email);
export const clearEmail = () => localStorage.removeItem(KEY);

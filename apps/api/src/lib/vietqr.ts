const BANK_CODE = /^[A-Za-z0-9]{2,12}$/;
const ACCOUNT_NUMBER = /^[0-9]{6,19}$/;

export const isValidBankCode = (v: string) => BANK_CODE.test(v);
export const isValidAccountNumber = (v: string) => ACCOUNT_NUMBER.test(v);

/** URL ảnh VietQR của img.vietqr.io (mẫu compact2). Số tài khoản/mã ngân hàng được kiểm tra chặt để không chèn được ký tự lạ vào đường dẫn. */
export function buildVietQrUrl(p: { bankCode: string; accountNumber: string; amount: number; content: string; accountName?: string | null }): string {
  if (!isValidBankCode(p.bankCode)) throw new RangeError('Mã ngân hàng không hợp lệ');
  if (!isValidAccountNumber(p.accountNumber)) throw new RangeError('Số tài khoản không hợp lệ');
  if (!Number.isSafeInteger(p.amount) || p.amount < 1) throw new RangeError('Số tiền không hợp lệ');

  let url = `https://img.vietqr.io/image/${p.bankCode}-${p.accountNumber}-compact2.png?amount=${p.amount}&addInfo=${encodeURIComponent(p.content)}`;
  if (p.accountName) url += `&accountName=${encodeURIComponent(p.accountName)}`;
  return url;
}

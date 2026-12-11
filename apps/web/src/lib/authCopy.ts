// Validação do formulário de acesso e mensagens de erro do Firebase Auth.
// Portado do Xilo Lib (public/js/account.js), com textos do GagSplit. Sem dependência do Firebase: testável.

export type AuthMode = 'in' | 'up' | 'reset';
export const PW_MIN = 8;

export const emailOk = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s ?? '').trim());

/** Confere o formulário antes de chamar o Firebase. Devolve a mensagem de erro ou ''. */
export function checkAuthForm(mode: AuthMode, { name = '', email = '', pw = '' } = {}): string {
  if (!emailOk(email)) return 'E-mail inválido.';
  if (mode === 'reset') return '';
  if (mode === 'up' && !String(name).trim()) return 'Digite seu nome.';
  if (mode === 'up' && String(pw).length < PW_MIN) return `A senha precisa de pelo menos ${PW_MIN} caracteres.`;
  if (mode === 'in' && !pw) return 'Digite sua senha.';
  return '';
}

/** Senha nova (troca de senha): mesmas regras do cadastro. */
export function checkNewPassword(pw: string, confirm: string): string {
  if (String(pw).length < PW_MIN) return `A senha precisa de pelo menos ${PW_MIN} caracteres.`;
  if (pw !== confirm) return 'As senhas não são iguais.';
  return '';
}

/** Código de erro do Firebase Auth -> mensagem clara (erros ficam sem gíria). */
export function authMsg(code: string | undefined): string {
  switch (code) {
    case 'auth/invalid-credential': case 'auth/wrong-password': case 'auth/user-not-found': case 'auth/invalid-login-credentials':
      return 'E-mail ou senha incorretos.';
    case 'auth/email-already-in-use': return 'Já existe uma conta com esse e-mail. Entre, ou use "Esqueci a senha".';
    case 'auth/weak-password': return `A senha precisa de pelo menos ${PW_MIN} caracteres.`;
    case 'auth/invalid-email': return 'E-mail inválido.';
    case 'auth/too-many-requests': return 'Muitas tentativas. Espere alguns minutos e tente de novo.';
    case 'auth/network-request-failed': return 'Sem conexão. Verifique a internet.';
    case 'auth/user-disabled': return 'Esta conta foi desativada.';
    case 'auth/operation-not-allowed': return 'Esta forma de entrar não está ativada.';
    case 'auth/requires-recent-login': return 'Por segurança, entre de novo antes de continuar.';
    case 'auth/user-mismatch': return 'Use a mesma conta com que você entrou.';
    case 'auth/account-exists-with-different-credential': return 'Esse e-mail já tem conta com outra forma de entrar. Use a forma que você usou antes.';
    case 'auth/popup-blocked': return 'O navegador bloqueou a janela do Google. Libere pop-ups e tente de novo.';
    default: return 'Não foi possível concluir. Tente de novo.';
  }
}

/** Códigos que significam "a pessoa fechou a janela": não mostram erro. */
export const isCancel = (code: string | undefined) =>
  code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';

export const CONFIRM_WORD = 'EXCLUIR';
export const confirmOk = (s: string) => String(s ?? '').trim().toUpperCase() === CONFIRM_WORD;

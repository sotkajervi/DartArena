// Published as password-reset.js by scripts/build-password-reset.cjs.
export {};

type AuthError = { code?: string; message: string };
type User = { id: string; email?: string };
type Result = { data: { user?: User | null }; error: AuthError | null };
type Auth = {
  onAuthStateChange(callback: (event: string, session: { user: User } | null) => void): unknown;
  getUser(): Promise<Result>;
  resetPasswordForEmail(
    email: string,
    options: { redirectTo: string; captchaToken?: string },
  ): Promise<{ error: AuthError | null }>;
  verifyOtp(options: { email: string; token: string; type: 'recovery'; options?: { captchaToken: string } }): Promise<Result>;
  updateUser(attributes: { password: string }): Promise<Result>;
  signOut(options: { scope: 'local' }): Promise<{ error: AuthError | null }>;
};
const sdk = (
  window as unknown as {
    supabase: { createClient(url: string, key: string, options: unknown): { auth: Auth } };
  }
).supabase;
const captcha = (window as unknown as { DartArenaAuthCaptcha?: { token(formId: string): Promise<string | undefined>; message(error: unknown): string | undefined } }).DartArenaAuthCaptcha;
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const message = element<HTMLParagraphElement>('resetMessage');
const requestForm = element<HTMLFormElement>('requestForm');
const passwordForm = element<HTMLFormElement>('passwordForm');
const codeForm = element<HTMLFormElement>('codeForm');
const submit = element<HTMLButtonElement>('savePassword');
const fragment = new URLSearchParams(location.hash.slice(1));
const isRecovery =
  fragment.get('type') === 'recovery' &&
  !!fragment.get('access_token') &&
  !!fragment.get('refresh_token');
let recoveryUserId: string | null = null;
let saving = false;
let verifying = false;
let requesting = false;

function say(text: string, error = false) {
  message.textContent = text;
  message.className = 'message ' + (error ? 'error' : 'ok');
}

function failRecovery() {
  recoveryUserId = null;
  passwordForm.hidden = true;
  requestForm.hidden = false;
  codeForm.hidden = false;
  say('Lenken er ugyldig eller utløpt. Bruk engangskoden eller be om en ny e-post.', true);
}

if (!sdk) {
  say('Kunne ikke laste innloggingstjenesten. Last siden på nytt og prøv igjen.', true);
  element<HTMLButtonElement>('sendReset').disabled = true;
  element<HTMLButtonElement>('verifyResetCode').disabled = true;
} else {
  // An isolated, memory-only client keeps recovery out of any active match's session.
  const { auth } = sdk.createClient(
    'https://jqpxlbhwvskhjbqrbidk.supabase.co',
    'sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK',
    {
      auth: {
        storageKey: 'dartarena-password-recovery',
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: isRecovery,
        flowType: 'implicit',
      },
    },
  );

  requestForm.onsubmit = async (event) => {
    event.preventDefault();
    const button = element<HTMLButtonElement>('sendReset');
    if (button.disabled || verifying || recoveryUserId) return;
    requesting = true;
    button.disabled = true;
    say('Sender tilbakestillingsmail…');
    try {
      // Fixed production destination; never accept a next/redirect URL from input.
      // The lobby entry forwards recovery fragments before its Supabase client starts.
      const captchaToken = await captcha?.token('requestForm');
      const email = element<HTMLInputElement>('resetEmail').value.trim();
      const { error } = await auth.resetPasswordForEmail(
        email,
        { redirectTo: 'https://sotkajervi.github.io/DartArena/', ...(captchaToken ? { captchaToken } : {}) },
      );
      if (error) throw error;
      element<HTMLInputElement>('codeEmail').value = email;
      codeForm.hidden = false;
      say('Hvis e-postadressen er registrert, får du en tilbakestillingsmail. Sjekk også søppelpost.');
    } catch (error) {
      const captchaMessage = captcha?.message(error);
      if (captchaMessage) return say(captchaMessage, true);
      const code = (error as AuthError).code;
      say(
        code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit'
          ? 'For mange forsøk. Vent litt før du prøver igjen.'
          : 'Kunne ikke sende lenken. Kontroller nettet og prøv igjen.',
        true,
      );
    } finally {
      requesting = false;
      button.disabled = false;
    }
  };

  codeForm.onsubmit = async (event) => {
    event.preventDefault();
    if (requesting || verifying || recoveryUserId || codeForm.hidden) return;
    const email = element<HTMLInputElement>('codeEmail').value.trim();
    const token = element<HTMLInputElement>('resetCode').value.trim();
    if (!email || !/^\d{6,10}$/.test(token)) return say('Skriv inn e-post og hele engangskoden fra den nyeste e-posten.', true);
    const button = element<HTMLButtonElement>('verifyResetCode');
    verifying = true;
    button.disabled = true;
    say('Kontrollerer engangskoden…');
    try {
      const captchaToken = await captcha?.token('codeForm');
      const { data, error } = await auth.verifyOtp({ email, token, type: 'recovery', ...(captchaToken ? { options: { captchaToken } } : {}) });
      if (error) throw error;
      if (!data.user?.id) throw new Error('Missing recovery user');
      const verified = await auth.getUser();
      if (verified.error || verified.data.user?.id !== data.user.id || verified.data.user.email?.toLowerCase() !== email.toLowerCase()) {
        await auth.signOut({ scope: 'local' }).catch(() => undefined);
        throw new Error('Unexpected account');
      }
      recoveryUserId = data.user.id;
      element<HTMLInputElement>('resetCode').value = '';
      requestForm.hidden = true;
      codeForm.hidden = true;
      passwordForm.hidden = false;
      submit.disabled = false;
      say('Engangskoden er bekreftet. Velg et nytt passord for kontoen din.');
      element<HTMLInputElement>('newPassword').focus();
    } catch (error) {
      const captchaMessage = captcha?.message(error);
      if (captchaMessage) return say(captchaMessage, true);
      const code = (error as AuthError).code;
      say(code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit'
        ? 'For mange forsøk. Vent litt før du prøver igjen.'
        : 'Engangskoden er ugyldig eller utløpt. Bruk den nyeste e-posten eller be om en ny.', true);
    } finally {
      verifying = false;
      button.disabled = false;
    }
  };

  auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY' && isRecovery && session?.user.id) {
      // Do not call asynchronous Auth methods while its event lock is held.
      setTimeout(() => {
        void (async () => {
          try {
            const { data, error } = await auth.getUser();
            if (error || data.user?.id !== session.user.id) return failRecovery();
            recoveryUserId = data.user.id;
            requestForm.hidden = true;
            codeForm.hidden = true;
            passwordForm.hidden = false;
            submit.disabled = false;
            say('Lenken er bekreftet. Velg et nytt passord for kontoen din.');
            element<HTMLInputElement>('newPassword').focus();
          } catch {
            failRecovery();
          }
        })();
      }, 0);
    }
  });

  passwordForm.onsubmit = async (event) => {
    event.preventDefault();
    if (!recoveryUserId || saving) return;
    const password = element<HTMLInputElement>('newPassword').value;
    if (password.length < 8) return say('Bruk minst 8 tegn i det nye passordet.', true);
    if (password !== element<HTMLInputElement>('confirmPassword').value)
      return say('Passordene er ikke like.', true);
    saving = true;
    submit.disabled = true;
    say('Lagrer nytt passord…');
    try {
      const verified = await auth.getUser();
      if (verified.error || verified.data.user?.id !== recoveryUserId) return failRecovery();
      const { data, error } = await auth.updateUser({ password });
      if (error) throw error;
      if (data.user?.id !== recoveryUserId) throw new Error('Unexpected account');
      recoveryUserId = null;
      passwordForm.reset();
      passwordForm.hidden = true;
      requestForm.hidden = true;
      codeForm.hidden = true;
      say(
        'Passordet er oppdatert. Logg inn med det nye passordet. Kontoen og kamphistorikken din er beholdt.',
      );
      // Only end this recovery session; do not sign out other tabs or matches.
      await auth.signOut({ scope: 'local' }).catch(() => undefined);
    } catch (error) {
      const code = (error as AuthError).code;
      say(
        code === 'same_password'
          ? 'Velg et annet passord enn det gamle.'
          : code === 'weak_password'
            ? 'Passordet er for svakt. Velg et lengre og mer unikt passord.'
            : 'Kunne ikke oppdatere passordet. Prøv igjen, eller be om en ny lenke.',
        true,
      );
    } finally {
      saving = false;
      submit.disabled = !recoveryUserId;
    }
  };

  if (isRecovery) {
    requestForm.hidden = true;
    codeForm.hidden = true;
    say('Kontrollerer lenken…');
    // getUser waits for URL initialization and also detects expired/invalid tokens.
    void auth
      .getUser()
      .then(({ error }) => {
        if (error) failRecovery();
      })
      .catch(failRecovery)
      .finally(() => history.replaceState(null, '', location.pathname));
  } else if (location.hash || new URLSearchParams(location.search).has('recovery')) {
    failRecovery();
    history.replaceState(null, '', location.pathname);
  }
}

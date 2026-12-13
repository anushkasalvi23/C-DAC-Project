import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSignIn } from "@clerk/clerk-react";
import { AuthLayout, Field, GoogleIcon, PasswordField, clerkError } from "../components/ui";

type Step = "credentials" | "second-factor" | "forgot" | "reset";

export default function Login() {
  const { isLoaded, signIn, setActive } = useSignIn();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  if (!isLoaded) return null;

  const finish = async (res: Awaited<ReturnType<typeof signIn.create>>) => {
    if (res.status === "complete") {
      await setActive({ session: res.createdSessionId });
      navigate("/dashboard", { replace: true });
      return true;
    }
    return false;
  };

  const run = (fn: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(clerkError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitCredentials = run(async () => {
    const res = await signIn.create({ identifier: email, password });
    if (await finish(res)) return;
    // New-device verification / MFA via email code
    const status: string = res.status ?? "";
    if (status === "needs_second_factor" || status === "needs_client_trust") {
      const factor = res.supportedSecondFactors?.find((f) => f.strategy === "email_code");
      if (factor && "emailAddressId" in factor) {
        await signIn.prepareSecondFactor({ strategy: "email_code", emailAddressId: factor.emailAddressId });
        setInfo(`We sent a verification code to ${email}.`);
        setStep("second-factor");
        return;
      }
    }
    setError("Additional verification is required that this app doesn't support yet.");
  });

  const submitSecondFactor = run(async () => {
    const res = await signIn.attemptSecondFactor({ strategy: "email_code", code });
    if (!(await finish(res))) setError("Verification incomplete. Please try again.");
  });

  const sendReset = run(async () => {
    await signIn.create({ strategy: "reset_password_email_code", identifier: email });
    setInfo(`We sent a reset code to ${email}.`);
    setStep("reset");
  });

  const submitReset = run(async () => {
    const res = await signIn.attemptFirstFactor({ strategy: "reset_password_email_code", code, password: newPassword });
    if (!(await finish(res))) setError("Could not reset password. Please try again.");
  });

  const google = async () => {
    setError("");
    try {
      await signIn.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: "/sso-callback",
        redirectUrlComplete: "/dashboard",
      });
    } catch (err) {
      setError(clerkError(err));
    }
  };

  const back = () => { setStep("credentials"); setError(""); setInfo(""); setCode(""); };

  if (step === "credentials") {
    return (
      <AuthLayout
        title="Welcome back!"
        subtitle={<>Don't have an account yet? <Link to="/signup">Sign up now</Link></>}
      >
        <form onSubmit={submitCredentials} className="form">
          <Field label="Email address" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordField label="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="row">
            <label className="check"><input type="checkbox" /> Remember me</label>
            <button type="button" className="link" onClick={() => { setStep("forgot"); setError(""); }}>Forgot password?</button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-pill" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
          <div className="or"><span>OR</span></div>
          <button type="button" className="btn btn-ghost btn-pill" onClick={google}><GoogleIcon /> Continue with Google</button>
        </form>
      </AuthLayout>
    );
  }

  if (step === "second-factor") {
    return (
      <AuthLayout title="Check your email" subtitle={info}>
        <form onSubmit={submitSecondFactor} className="form">
          <Field label="Verification code" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-pill" disabled={busy}>{busy ? "Verifying…" : "Verify"}</button>
          <button type="button" className="link center" onClick={back}>Back to log in</button>
        </form>
      </AuthLayout>
    );
  }

  if (step === "forgot") {
    return (
      <AuthLayout title="Reset password" subtitle="Enter your email and we'll send you a reset code.">
        <form onSubmit={sendReset} className="form">
          <Field label="Email address" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-pill" disabled={busy}>{busy ? "Sending…" : "Send code"}</button>
          <button type="button" className="link center" onClick={back}>Back to log in</button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" subtitle={info}>
      <form onSubmit={submitReset} className="form">
        <Field label="Reset code" inputMode="numeric" required value={code} onChange={(e) => setCode(e.target.value)} />
        <PasswordField label="New password" autoComplete="new-password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-pill" disabled={busy}>{busy ? "Saving…" : "Reset password"}</button>
        <button type="button" className="link center" onClick={back}>Back to log in</button>
      </form>
    </AuthLayout>
  );
}

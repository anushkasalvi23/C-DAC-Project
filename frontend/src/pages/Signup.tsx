import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSignUp } from "@clerk/clerk-react";
import { AuthLayout, Field, GoogleIcon, PasswordField, clerkError } from "../components/ui";

export default function Signup() {
  const { isLoaded, signUp, setActive } = useSignUp();
  const navigate = useNavigate();
  const [verifying, setVerifying] = useState(false);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!isLoaded) return null;

  const complete = async (res: typeof signUp) => {
    if (res.status === "complete") {
      await setActive({ session: res.createdSessionId });
      navigate("/dashboard", { replace: true });
    } else {
      setError("Sign-up needs more information than this form collects. Check your Clerk instance settings.");
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await signUp.create({ emailAddress: email, password, firstName: first, lastName: last });
      if (res.status === "complete") return await complete(res);
      await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
      setVerifying(true);
    } catch (err) {
      setError(clerkError(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await signUp.attemptEmailAddressVerification({ code });
      await complete(res);
    } catch (err) {
      setError(clerkError(err));
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setError("");
    try {
      await signUp.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: "/sso-callback",
        redirectUrlComplete: "/dashboard",
      });
    } catch (err) {
      setError(clerkError(err));
    }
  };

  if (verifying) {
    return (
      <AuthLayout title="Verify your email" subtitle={`Enter the code we sent to ${email}.`}>
        <form onSubmit={verify} className="form">
          <Field label="Verification code" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-pill" disabled={busy}>{busy ? "Verifying…" : "Verify & continue"}</button>
          <button type="button" className="link center" onClick={() => signUp.prepareEmailAddressVerification({ strategy: "email_code" })}>Resend code</button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your account" subtitle={<>Already have an account? <Link to="/login">Log in</Link></>}>
      <form onSubmit={submit} className="form">
        <div className="two">
          <Field label="First name" autoComplete="given-name" required value={first} onChange={(e) => setFirst(e.target.value)} />
          <Field label="Last name" autoComplete="family-name" required value={last} onChange={(e) => setLast(e.target.value)} />
        </div>
        <Field label="Email address" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label="Password (min. 8 characters)" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        {/* Required by Clerk for bot protection in custom flows */}
        <div id="clerk-captcha" />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-pill" disabled={busy}>{busy ? "Creating account…" : "Sign up"}</button>
        <div className="or"><span>OR</span></div>
        <button type="button" className="btn btn-ghost btn-pill" onClick={google}><GoogleIcon /> Continue with Google</button>
      </form>
    </AuthLayout>
  );
}

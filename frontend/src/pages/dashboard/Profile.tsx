import { useState, type FormEvent } from "react";
import { useClerk, useUser } from "@clerk/clerk-react";
import { Field, Spinner, clerkError } from "../../components/ui";

export default function Profile() {
  const { isLoaded, user } = useUser();
  const { signOut } = useClerk();
  const [first, setFirst] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isLoaded || !user) return <Spinner />;
  const f = first ?? user.firstName ?? "";
  const l = last ?? user.lastName ?? "";

  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { await user.update({ firstName: f, lastName: l }); setFirst(null); setLast(null); setMsg({ ok: true, text: "Profile updated." }); }
    catch (err) { setMsg({ ok: false, text: clerkError(err) }); }
    finally { setBusy(false); }
  };

  const photo = async (file?: File) => {
    if (!file) return;
    setMsg(null);
    try { await user.setProfileImage({ file }); setMsg({ ok: true, text: "Photo updated." }); }
    catch (err) { setMsg({ ok: false, text: clerkError(err) }); }
  };

  return (
    <div className="stack narrow">
      <section className="card profile-head">
        <span className="avatar lg">{user.imageUrl ? <img src={user.imageUrl} alt="" /> : (user.firstName ?? "U")[0]}</span>
        <div>
          <h3>{user.fullName ?? "Your account"}</h3>
          <p className="muted">{user.primaryEmailAddress?.emailAddress}</p>
          <label className="link photo-link">Change photo<input type="file" accept="image/*" hidden onChange={(e) => photo(e.target.files?.[0])} /></label>
        </div>
      </section>
      <section className="card">
        <h3>Personal details</h3>
        <form className="form" onSubmit={save}>
          <div className="two">
            <Field label="First name" value={f} onChange={(e) => setFirst(e.target.value)} />
            <Field label="Last name" value={l} onChange={(e) => setLast(e.target.value)} />
          </div>
          <button className="btn btn-primary" disabled={busy} style={{ alignSelf: "flex-start" }}>{busy ? "Saving…" : "Save changes"}</button>
        </form>
        <p className="muted small">Member since {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—"}</p>
      </section>
      {msg && <div className={msg.ok ? "success" : "error"} role="status">{msg.text}</div>}
      <section className="card">
        <h3>Session</h3>
        <p className="muted">Sign out of Agni-Rakshak on this device.</p>
        <button className="btn btn-ghost danger-text" onClick={() => signOut({ redirectUrl: "/" })}>Sign out</button>
      </section>
    </div>
  );
}

import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ClerkProvider, useAuth } from "@clerk/clerk-react";
import type { ReactNode } from "react";
import { setTokenGetter } from "./api";
import App from "./App";
import "./styles.css";

const key = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;
if (!key) throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env");

function ApiAuthBridge({ children }: { children: ReactNode }) {
  const { getToken } = useAuth();
  setTokenGetter(getToken);
  return <>{children}</>;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ClerkProvider publishableKey={key} afterSignOutUrl="/">
        <ApiAuthBridge>
          <App />
        </ApiAuthBridge>
      </ClerkProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

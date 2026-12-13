import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ClerkProvider } from "@clerk/clerk-react";
import App from "./App";
import "./styles.css";

const key = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;
if (!key) throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ClerkProvider publishableKey={key} afterSignOutUrl="/">
        <App />
      </ClerkProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

import { PRODUCT_NAME } from "../../lib/config";

// Public auth pages: centered card, no app chrome.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 28 }}>
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: "50%",
            backgroundColor: "#F04E0D",
          }}
        />
        <span style={{ fontSize: 20, fontWeight: 700, color: "#1B1817" }}>{PRODUCT_NAME}</span>
      </div>
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          backgroundColor: "#FFFFFF",
          border: "1px solid #E8E2DB",
          borderRadius: 14,
          boxShadow: "0 8px 24px rgba(23,20,18,0.06)",
          padding: 28,
        }}
      >
        {children}
      </div>
    </div>
  );
}

// Public auth pages: one clean centered card, no app chrome, no branding
// header — login doesn't know (or show) any company.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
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

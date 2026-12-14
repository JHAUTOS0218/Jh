import type { Metadata, Viewport } from "next";
import "./comando.css";

export const metadata: Metadata = {
  title: "JH Comando",
  description: "Centro de comando de tareas de JH",
  manifest: "/comando.webmanifest",
  applicationName: "JH Comando",
  appleWebApp: { capable: true, title: "JH Comando", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/icons/comando-192.png?v=1", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/comando-apple-touch-icon.png?v=1", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#0C0D10",
};

export default function ComandoLayout({ children }: { children: React.ReactNode }) {
  return children;
}

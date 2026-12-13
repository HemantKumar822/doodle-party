import type { Metadata } from "next";
import { Fredoka, JetBrains_Mono, Permanent_Marker } from "next/font/google";
import "./globals.css";
import { AudioProvider } from "./_contexts/AudioContext";
import { ToastProvider } from "./_components/ui/Toast";

const permanentMarker = Permanent_Marker({
  weight: "400",
  variable: "--font-permanent-marker",
  subsets: ["latin"],
});

const fredoka = Fredoka({
  weight: ["500", "600", "700"],
  variable: "--font-heading",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  weight: ["500", "700"],
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Doodle Party",
  description: "A hand-drawn multiplayer drawing game",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${permanentMarker.variable} ${fredoka.variable} ${jetbrainsMono.variable} antialiased`}
      >
        <AudioProvider>
          <ToastProvider>
            {children}
          </ToastProvider>
        </AudioProvider>
      </body>
    </html>
  );
}

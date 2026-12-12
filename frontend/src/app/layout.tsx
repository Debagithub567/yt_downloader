import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "mediadownloader. — Keep the good stuff.",
  description: "Paste a public video link, choose a quality, and prepare a video or audio download.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

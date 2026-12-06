import './ui/global.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Assetly | Asset inventory',
  description: 'Turn inconsistent asset spreadsheets into a clean, reviewable inventory.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

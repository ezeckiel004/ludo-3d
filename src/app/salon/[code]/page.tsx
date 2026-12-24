import type { Metadata } from 'next';
import { RoomClient } from '@/components/online/RoomClient';

export const metadata: Metadata = {
  title: 'Salon en ligne',
  description: 'Rejoins un salon privé de Ludo 3D et joue en ligne avec tes amis.',
};

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <RoomClient code={decodeURIComponent(code)} />;
}

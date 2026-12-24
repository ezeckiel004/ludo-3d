import type { Metadata } from 'next';
import { LocalGame } from '@/components/game/LocalGame';

export const metadata: Metadata = {
  title: 'Partie locale',
  description: 'Joue au Ludo 3D à 2, 3 ou 4 sur le même appareil.',
};

export default function LocalGamePage() {
  return <LocalGame mode="local" />;
}

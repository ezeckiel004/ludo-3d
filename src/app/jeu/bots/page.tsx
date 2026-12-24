import type { Metadata } from 'next';
import { LocalGame } from '@/components/game/LocalGame';

export const metadata: Metadata = {
  title: 'Contre l’ordinateur',
  description: 'Affronte 1 à 3 bots au Ludo 3D, en facile, moyen ou difficile.',
};

export default function BotGamePage() {
  return <LocalGame mode="bot" />;
}

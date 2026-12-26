import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowUp, BookOpen, Camera, Crosshair, Dices, Lock, Shield, Undo2 } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Règles du jeu',
  description: 'Toutes les règles du Ludo 3D : mode classique et mode Règles africaines, caméra et options.',
};

const CLASSIC_RULES = [
  {
    icon: <Dices className="h-4 w-4" />,
    title: 'Lancer et sortie de base',
    text: 'Un seul dé. Il faut un 6 pour sortir un pion de sa base. Un 6 donne un nouveau lancer après le déplacement. Trois 6 consécutifs : le troisième est annulé et le tour passe.',
  },
  {
    icon: <Shield className="h-4 w-4" />,
    title: 'Cases sûres et protection',
    text: 'Huit cases sont sûres : les quatre départs (0, 13, 26, 39) et les quatre étoiles (8, 21, 34, 47). Aucune capture n’y est possible. Deux pions de même couleur sur une case sont protégés, mais ne bloquent pas le passage.',
  },
  {
    icon: <BookOpen className="h-4 w-4" />,
    title: 'Capture et bonus',
    text: 'Tomber sur un pion adverse seul, hors case sûre, le renvoie à sa base et vous offre un lancer bonus. Un pion arrivé au centre donne aussi un lancer bonus.',
  },
  {
    icon: <Crosshair className="h-4 w-4" />,
    title: 'Arrivée et classement',
    text: 'Chaque couleur a 52 cases de piste (0 à 50), puis 5 cases de couloir (51 à 55). Il faut le nombre exact pour atteindre l’arrivée (56). Le premier à rentrer ses 4 pions gagne ; la partie continue pour les places suivantes. Un seul coup possible est joué automatiquement.',
  },
];

const AFRICAN_RULES: Array<{ n: number; title: string; text: string; icon?: React.ReactNode }> = [
  {
    n: 1,
    title: 'Joueurs, couleurs et pions',
    text: 'De 2 à 4 joueurs, 4 pions par couleur. À 2 joueurs, chacun contrôle 2 couleurs opposées en diagonale (8 pions) : rouge + jaune contre vert + bleu. Les tours alternent autour du plateau : rouge, vert, jaune, bleu.',
  },
  {
    n: 2,
    title: 'Deux dés',
    text: 'Deux dés sont lancés à chaque tour. En ligne, c’est le serveur qui les tire.',
    icon: <Dices className="h-4 w-4" />,
  },
  {
    n: 3,
    title: 'Sortie de base',
    text: 'Il faut un 6 sur l’un des deux dés pour sortir un pion. Le 6 sort le pion sur sa case de départ ; l’autre dé reste à jouer. Si le pion sorti est le seul pion en jeu, il avance automatiquement de la valeur de l’autre dé (6 + 4 = sortie puis 4 cases). Si d’autres pions sont en jeu, on choisit le pion qui joue l’autre dé. L’ordre des dés ne compte pas : 4 + 6 donne la même chose que 6 + 4. Avec un double 6, on peut sortir deux pions, ou sortir un pion et l’avancer de 6.',
  },
  {
    n: 4,
    title: 'Répartition des dés',
    text: 'Les deux valeurs se répartissent sur deux pions différents (un dé par pion) ou s’additionnent sur un seul pion. Les deux dés doivent toujours être joués : un coup qui n’utilise qu’un seul dé n’est proposé que si le dé restant peut ensuite être joué par un autre pion. S’il n’y a pas d’autre pion jouable, on joue la somme des deux dés. Un même pion ne fait qu’une action par lancer : un pion qui capture avec un dé ne peut pas avancer avec l’autre dé, un autre pion doit jouer ce dé. Exception : le pion qui vient de sortir de base peut jouer le dé restant (règle 3). Tous les coups possibles sont affichés en bas de l’écran, avec le dé ou la somme utilisés.',
  },
  {
    n: 5,
    title: 'Double 6',
    text: 'Un double 6 permet de rejouer après avoir utilisé les dés. La règle classique des trois 6 ne s’applique pas dans ce mode.',
  },
  {
    n: 6,
    title: 'Capture',
    text: 'Un pion capturé ne retourne pas dans sa propre base : il est retenu dans la base de l’adversaire qui l’a capturé. Pour le récupérer, il faut faire un 6 sur un dé : le pion revient alors dans sa propre base, pas sur la piste. Il faut ensuite un autre 6 pour le sortir de la base sur sa case de départ. Une capture ne donne pas de lancer bonus dans ce mode : seul le double 6 fait rejouer.',
  },
  {
    n: 7,
    title: 'Capture partout',
    text: 'La capture est possible sur toutes les cases de la piste, y compris les cases de départ et les étoiles. En mode africain, aucune case n’est protégée et les étoiles ne sont pas affichées.',
  },
  {
    n: 8,
    title: 'Capture par derrière',
    text: 'Un pion peut reculer d’une valeur d’un dé, ou de la somme des deux, uniquement pour capturer un pion adverse. C’est possible depuis n’importe quelle case de la piste, y compris au-delà de sa propre case de départ : le pion s’arrête alors sur la case de capture, derrière son départ. La piste étant circulaire, cette case est proche de la fin de son parcours : le pion rentre donc dans son couloir final dès que ses dés le lui permettent (c’est un raccourci vers l’arrivée). Seule la case juste avant son départ (recul d’une seule case) le renvoie sur sa case de départ. La capture par derrière reste un choix : on peut toujours avancer à la place. Sur le plateau, une flèche signale un pion qui peut reculer pour capturer.',
    icon: <Undo2 className="h-4 w-4" />,
  },
  {
    n: 9,
    title: 'Couloir final adverse',
    text: 'Un pion peut entrer dans le couloir final d’un adversaire, uniquement pour capturer, en comptant les cases exactes depuis la piste. Il y reste bloqué (cadenas affiché) jusqu’à ce que son propriétaire fasse un double 6 en un seul lancer. Ce double 6 sert à le ressortir à l’entrée du couloir et donne un nouveau lancer. Un pion bloqué ne peut être capturé que par le propriétaire du couloir. Plusieurs pions bloqués peuvent cohabiter sur une case.',
    icon: <Lock className="h-4 w-4" />,
  },
  {
    n: 10,
    title: 'Couloir final propre',
    text: 'Un pion dans son propre couloir final ne recule jamais. Il faut le nombre exact pour atteindre l’arrivée.',
  },
  {
    n: 11,
    title: 'Capture sans arrivée',
    text: 'Une capture ordinaire, par l’avant ou par l’arrière, ne fait pas arriver le pion à la maison : il s’arrête sur la case de capture et continue son parcours normalement. Capture rapide : un pion peut aussi reculer de la valeur d’un dé, ou de la somme des deux, pour capturer un adversaire placé derrière sa case de départ. Le pion adverse est retenu dans la base du captureur ; le pion qui a capturé reste sur la case de capture, derrière son départ, puis continue son parcours depuis cette case jusqu’à l’arrivée : comme cette case est en fin de parcours, il entre dans son couloir final dès que ses dés le permettent. La capture est facultative : on peut avancer à la place. Les deux choix sont affichés dans « Coups possibles ».',
    icon: <Undo2 className="h-4 w-4" />,
  },
  {
    n: 12,
    title: 'Option de salon : barrage',
    text: 'Deux pions de même couleur sur une case de la piste forment un barrage : les pions adverses ne peuvent ni passer par-dessus, ni s’y arrêter, ni les capturer. Les pions de la même équipe ne sont pas bloqués. Sans cette option, tomber sur deux pions adverses les capture tous.',
  },
  {
    n: 13,
    title: 'Victoire',
    text: 'Le premier joueur qui rentre tous ses pions gagne. À 2 joueurs, il faut rentrer les 8 pions de son équipe (ses deux couleurs). À 3 ou 4 joueurs, la partie continue pour attribuer les places suivantes.',
    icon: <ArrowUp className="h-4 w-4" />,
  },
];

export default function RulesPage() {
  return (
    <div className="min-h-dvh px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-4xl">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="btn btn-ghost btn-sm">
            <ArrowLeft className="h-4 w-4" /> Retour à l’accueil
          </Link>
          <Link href="/jeu/local" className="btn btn-gold btn-sm">
            <Dices className="h-4 w-4" /> Jouer
          </Link>
        </div>

        <header className="glass mt-4 rounded-[1.8rem] p-5 sm:p-7">
          <p className="kicker text-[0.64rem]">Règles du jeu</p>
          <h1 className="mt-2 font-display text-3xl text-gold-gradient sm:text-4xl">Ludo 3D — mode classique et Règles africaines</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ivory/65">
            Le Ludo 3D propose deux façons de jouer, choisies à la création de la partie ou du salon : le Ludo classique ou les
            Règles africaines. En cas de contradiction entre ce document et le jeu, ce document s’applique.
          </p>
          <nav className="mt-4 flex flex-wrap gap-2 text-xs">
            <a href="#classique" className="chip px-3 py-1.5">Ludo classique</a>
            <a href="#africaines" className="chip px-3 py-1.5">Règles africaines</a>
            <a href="#camera" className="chip px-3 py-1.5">Caméra</a>
          </nav>
        </header>

        <section id="classique" className="glass mt-5 scroll-mt-4 rounded-[1.8rem] p-5 sm:p-7">
          <p className="kicker text-[0.62rem]">Mode classique</p>
          <h2 className="mt-1.5 font-display text-2xl text-ivory sm:text-3xl">Le Ludo de toujours</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {CLASSIC_RULES.map((rule) => (
              <article key={rule.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <h3 className="flex items-center gap-2 text-sm font-bold text-ivory">
                  <span className="text-gold">{rule.icon}</span> {rule.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ivory/60">{rule.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="africaines" className="glass mt-5 scroll-mt-4 rounded-[1.8rem] p-5 sm:p-7">
          <p className="kicker text-[0.62rem]">Mode Règles africaines</p>
          <h2 className="mt-1.5 font-display text-2xl text-ivory sm:text-3xl">Deux dés, capture partout, recul et couloirs adverses</h2>
          <p className="mt-2 text-sm leading-relaxed text-ivory/60">
            Choisi à la création du salon ou de la partie (en ligne, local ou contre l’ordinateur). Les bots appliquent les mêmes
            règles. L’option de barrage (règle 12) se règle à la création.
          </p>
          <ol className="mt-4 space-y-2.5">
            {AFRICAN_RULES.map((rule) => (
              <li key={rule.n} className="rounded-2xl border border-gold/15 bg-gold/[0.045] p-3.5 sm:p-4">
                <h3 className="flex items-start gap-2.5 text-sm font-bold text-ivory">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-gold/40 bg-night/70 text-[0.7rem] font-black text-gold">
                    {rule.n}
                  </span>
                  <span className="flex-1 pt-0.5">
                    {rule.title}
                    {rule.icon && <span className="ml-2 inline-flex align-middle text-gold">{rule.icon}</span>}
                  </span>
                </h3>
                <p className="mt-1.5 pl-[2.1rem] text-xs leading-relaxed text-ivory/65">{rule.text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-4 grid gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs leading-relaxed text-ivory/65 sm:grid-cols-3">
            <p className="flex items-center gap-2"><ArrowUp className="h-4 w-4 shrink-0 text-gold" /> Flèche : coup possible en avant</p>
            <p className="flex items-center gap-2"><Undo2 className="h-4 w-4 shrink-0 text-gold" /> Flèche retour : recul pour capturer</p>
            <p className="flex items-center gap-2"><Lock className="h-4 w-4 shrink-0 text-gold" /> Cadenas : pion bloqué dans un couloir adverse</p>
          </div>
        </section>

        <section id="camera" className="glass mt-5 scroll-mt-4 rounded-[1.8rem] p-5 sm:p-7">
          <p className="kicker text-[0.62rem]">Caméra</p>
          <h2 className="mt-1.5 flex items-center gap-2 font-display text-2xl text-ivory sm:text-3xl">
            <Camera className="h-6 w-6 text-gold" /> Ta base toujours en bas de l’écran
          </h2>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-ivory/65">
            <li>Le serveur attribue les couleurs. Chaque appareil en déduit automatiquement son point de vue : la caméra tourne autour du plateau pour placer la base du joueur en bas de l’écran, face à lui.</li>
            <li>En duel (2 couleurs), le plateau est cadré depuis le côté de la couleur principale du joueur : rouge ou vert. En règles africaines à 2 joueurs, chaque joueur voit son côté principal (rouge pour rouge + jaune, vert pour vert + bleu).</li>
            <li>Le cadrage s’adapte au mobile en portrait et à l’écran paysage : plateau entier, bases visibles, dés et boutons dégagés.</li>
            <li>Après une capture ou une arrivée, la caméra suit brièvement l’action puis revient à la vue du joueur.</li>
            <li>La vue est conservée après un rechargement ou une reconnexion : elle dépend uniquement des couleurs attribuées par le serveur.</li>
            <li>En partie locale sur un seul appareil, la caméra pivote doucement vers le joueur dont c’est le tour. L’option « Caméra suit le tour (local) » dans les options de jeu permet de désactiver cette rotation.</li>
            <li>Le bouton « Recentrer » ramène la caméra sur ton côté. Le bouton « Vue de dessus » affiche le plateau à plat, orienté lui aussi vers le joueur.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

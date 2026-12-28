import {
  Atom,
  BookOpen,
  BookOpenText,
  Brain,
  Calculator,
  ChartColumn,
  ChartNoAxesCombined,
  Clock,
  CloudRainWind,
  CodeXml,
  Cog,
  Dumbbell,
  Flag,
  FlaskConical,
  Globe,
  GraduationCap,
  HandCoins,
  IdCard,
  Landmark,
  Languages,
  Leaf,
  MessageCircle,
  Microscope,
  Mountain,
  Music,
  Music2,
  Orbit,
  Palette,
  Puzzle,
  Scale,
  Stethoscope,
  TicketPercent,
  UsersRound,
  Wallet,
  Whistle,
  type LucideIcon,
} from 'lucide-react';

const subjectFamilies: ReadonlyArray<readonly [LucideIcon, ...string[]]> = [
  [Microscope, 'biology', 'life science', 'life sciences'],
  [CodeXml, 'computing', 'computer science', 'information technology', 'ict', 'programming'],
  [Calculator, 'mathematics', 'math', 'general mathematics', 'algebra', 'geometry', 'calculus'],
  [FlaskConical, 'chemistry', 'general chemistry', 'biochemistry'],
  [Atom, 'physics', 'general physics', 'physical science'],
  [Mountain, 'earth science', 'earth and life science', 'geology'],
  [Landmark, 'history', 'philippine history', 'world history', 'kasaysayan'],
  [Globe, 'geography', 'philippine geography', 'world geography'],
  [Languages, 'languages', 'language', 'english', 'filipino', 'linguistics'],
  [BookOpenText, 'literature', 'philippine literature', 'world literature', 'creative writing'],
  [Stethoscope, 'health', 'health science', 'health sciences', 'medicine', 'nursing', 'public health'],
  [ChartNoAxesCombined, 'economics', 'business', 'accounting', 'entrepreneurship', 'finance', 'abm'],
  [Orbit, 'astronomy', 'space science'],
  [Leaf, 'environmental science', 'environmental studies', 'ecology'],
  [Cog, 'engineering', 'technology and livelihood education', 'tle'],
  [ChartColumn, 'statistics', 'statistics and probability', 'data science'],
  [UsersRound, 'social sciences', 'social studies', 'sociology', 'anthropology', 'araling panlipunan', 'humss'],
  [Palette, 'arts', 'art', 'visual arts', 'fine arts', 'design'],
  [Music2, 'music', 'music theory'],
  [GraduationCap, 'education', 'teaching', 'pedagogy'],
  [Scale, 'law and civics', 'law', 'civics', 'political science', 'philippine politics and governance'],
  [Brain, 'psychology', 'personal development'],
  [Dumbbell, 'physical education', 'pe', 'sports science'],
];

const subjectIcons = new Map(
  subjectFamilies.flatMap(([Icon, ...names]) => {
    const icon = <Icon size={20} />;
    return names.map((name) => [name, icon] as const);
  }),
);

const reviewerIcons = new Map(
  Object.entries({
    'aabot-pa-ba': <Clock size={20} />,
    'bugtong-bugtong': <Puzzle size={20} />,
    'gets-mo-ba-ang-gc': <MessageCircle size={20} />,
    'hulaan-ang-kanta': <Music size={20} />,
    'ikaw-ang-ref': <Whistle size={20} />,
    'kasya-ba': <Wallet size={20} />,
    'magkano-ambag-ko': <HandCoins size={20} />,
    'may-discount-ka-ba': <IdCard size={20} />,
    'sulit-ba-yung-promo': <TicketPercent size={20} />,
    'tag-ulan-na': <CloudRainWind size={20} />,
    'totoo-ba-yan': <Leaf size={20} />,
    'watawat-at-lupang-hinirang': <Flag size={20} />,
  }),
);

const LOOKS = {
  flat: 'saved-set-icon',
  glass: 'reviewer-glass-icon text-saved-set',
  lead: 'reviewer-glass-icon reviewer-lead-icon text-saved-set',
};

type ReviewerSubjectIconProps = Readonly<{
  subject: string | undefined;
  setKey?: string;
  /** Public reviewers are glass, and `lead` is the big one. Browse keeps flat icons, as the decks beside it do. */
  look?: keyof typeof LOOKS;
}>;

export function ReviewerSubjectIcon({ subject, setKey, look = 'flat' }: ReviewerSubjectIconProps) {
  const key =
    subject
      ?.normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim() ?? '';
  const reviewerIcon = setKey ? reviewerIcons.get(setKey) : undefined;
  const icon = reviewerIcon ?? subjectIcons.get(key) ?? <BookOpen size={20} />;
  return (
    <span aria-hidden="true" className={`collection-icon ${LOOKS[look]}`}>
      {icon}
    </span>
  );
}

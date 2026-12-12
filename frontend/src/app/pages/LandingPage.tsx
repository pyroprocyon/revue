import './landing.css';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  Brain,
  ChartNoAxesColumnIncreasing,
  LogIn,
  Menu,
  SunMoon,
  UserRoundPlus,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { usePublicContentQueries } from '../../features/catalog/presentation/PublicContentProvider';
import { SampleCard } from '../../features/study/presentation/SampleCard';
import { HOW_IT_WORKS_PATH, JOIN_PATH, SETS_PATH, TODAY_PATH } from '../../shared/navigation/paths';
import { usePublicSession } from '../../shared/navigation/publicSession';
import { shouldWaitForSession } from '../../shared/navigation/signedInHint';
import {
  blueAccentButton,
  blueAccountOutlinedButton,
  blueGlassOutlineButton,
  iconButtonSize,
  indigoGlassButton,
  quietGlassOutline,
} from '../../shared/ui/buttonStyles';
import { AppearanceChoice } from '../../shared/ui/AppearanceChoice';
import { AccountHeaderLink, HomeLink } from '../../shared/ui/HeaderLinks';
import { roundIconButton } from '../../shared/ui/IconButton';
import { SessionCheckScreen } from '../../shared/ui/MessageScreen';
import { LandingLayout } from './LandingLayout';

const STUDY_BENEFITS = [
  {
    title: 'See what you know.',
    description: 'Test yourself before checking the answer.',
    icon: Brain,
    illustration: 'landing-illustration-flashcards',
  },
  {
    title: 'Know what to review.',
    description: "Revue brings cards back when they're due.",
    icon: ChartNoAxesColumnIncreasing,
    illustration: 'landing-illustration-calendar',
  },
  {
    title: 'Find your study rhythm.',
    description: 'See your study days add up.',
    icon: Zap,
    illustration: 'landing-illustration-study-path',
  },
];

export function LandingPage() {
  const { hash } = useLocation();
  const session = usePublicSession();
  const { onboardingSetsQuery } = usePublicContentQueries();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (session !== 'signed-out') return;
    void queryClient.query(onboardingSetsQuery).catch(() => {
      // The set list owns error feedback when the visitor opens it.
    });
  }, [queryClient, onboardingSetsQuery, session]);

  if (session === 'checking' && shouldWaitForSession()) return <SessionCheckScreen />;
  if (hash === '#how-it-works') return <Navigate to={HOW_IT_WORKS_PATH} replace />;
  if (session === 'signed-in') return <Navigate to={TODAY_PATH} replace />;

  return (
    <LandingLayout top={<LandingNavigation showAccountLinks={session === 'signed-out'} />}>
      <section aria-labelledby="landing-heading" className="landing-intro">
        <div className="landing-hero min-w-0">
          <h1 id="landing-heading" className="public-page-title public-page-title-accent landing-title">
            <span>Get that</span> <span className="public-page-emphasis landing-title-quote">‘I know this’</span>{' '}
            <span>feeling.</span>
          </h1>
          <div className="landing-message">
            <p className="landing-lead">Remember what you study, from your next quiz to your biggest exam.</p>
            <Link to={SETS_PATH} className={`${indigoGlassButton} landing-start`}>
              Start studying
              <ArrowRight aria-hidden="true" className="shrink-0" size={20} />
            </Link>
            <p className="landing-microcopy text-muted">Try 5 cards. No account needed.</p>
          </div>
        </div>
        <SampleCard />
      </section>
      <ul aria-label="Study with Revue" className="landing-benefits">
        {STUDY_BENEFITS.map(({ title, description, icon: Icon, illustration }) => (
          <li key={title}>
            <span
              aria-hidden="true"
              className={`landing-benefit-icon ${illustration} icon-tile grid shrink-0 place-items-center bg-accent-soft text-accent`}
            >
              <Icon className="size-6" />
            </span>
            <div>
              <p className="font-bold">{title}</p>
              <p className="landing-benefit-description mt-1 text-muted">{description}</p>
            </div>
          </li>
        ))}
      </ul>
    </LandingLayout>
  );
}

function LandingNavigation({ showAccountLinks }: Readonly<{ showAccountLinks: boolean }>) {
  const menuId = useId();
  const menuAppearanceId = useId();
  const appearancePanelId = useId();
  const appearanceTitleId = useId();
  return (
    <>
      <HomeLink />
      <nav aria-label="Study" className="landing-study-nav">
        <HowItWorksLink />
      </nav>
      <nav aria-label="Account" className={`landing-accounts ${showAccountLinks ? '' : 'invisible'}`}>
        <AccountHeaderLink className={blueAccentButton} />
        <Link to={JOIN_PATH} className={blueAccountOutlinedButton}>
          Create account
        </Link>
      </nav>
      <div className="landing-menu">
        <button
          type="button"
          aria-label="Menu"
          popoverTarget={menuId}
          className={`${roundIconButton} ${iconButtonSize}`}
        >
          <Menu aria-hidden="true" size={24} />
        </button>
        {/* oxlint-disable-next-line revue/browser-support -- Safari on iOS before 18.3 closes it on an outside tap only while the page listens for pointerdown, which touchFocus.ts does. */}
        <nav id={menuId} popover="auto" aria-label="Menu" className="landing-menu-links rounded-card">
          <HowItWorksLink leading={<LandingMenuIcon icon={BookOpen} />} />
          {showAccountLinks && (
            <div className="landing-menu-accounts border-t border-line">
              <Link to={JOIN_PATH} className="pressable landing-menu-create">
                <LandingMenuIcon icon={UserRoundPlus} />
                Create account
              </Link>
              <AccountHeaderLink
                className={`${blueGlassOutlineButton} ${quietGlassOutline} landing-menu-sign-in`}
                leading={<LandingMenuIcon icon={LogIn} />}
              />
            </div>
          )}
          <div className="landing-menu-appearance border-t border-line">
            <p id={menuAppearanceId} className="landing-appearance-title">
              Appearance
            </p>
            <AppearanceChoice labelledBy={menuAppearanceId} layout="stacked" />
          </div>
        </nav>
      </div>
      <div className="landing-appearance">
        <button
          type="button"
          aria-label="Appearance"
          popoverTarget={appearancePanelId}
          className={`${roundIconButton} ${iconButtonSize}`}
        >
          <SunMoon aria-hidden="true" size={22} />
        </button>
        {/* oxlint-disable-next-line revue/browser-support -- Safari on iOS before 18.3 closes it on an outside tap only while the page listens for pointerdown, which touchFocus.ts does. */}
        <div id={appearancePanelId} popover="auto" className="landing-appearance-panel rounded-card">
          <p id={appearanceTitleId} className="landing-appearance-title">
            Appearance
          </p>
          <AppearanceChoice labelledBy={appearanceTitleId} layout="list" />
        </div>
      </div>
    </>
  );
}

function HowItWorksLink({ leading }: Readonly<{ leading?: ReactNode }>) {
  return (
    <Link to={HOW_IT_WORKS_PATH} className="pressable">
      {leading}
      How it works
    </Link>
  );
}

function LandingMenuIcon({ icon: Icon }: Readonly<{ icon: LucideIcon }>) {
  return (
    <span aria-hidden="true" className="landing-menu-icon">
      <Icon size={16} />
    </span>
  );
}

import { Moon } from 'lucide-react';
import { AppearanceChoice } from '../../../shared/ui/AppearanceChoice';
import { APPEARANCE_LABELS } from '../../../shared/ui/appearance';
import { useAppearance } from '../../../shared/ui/useAppearance';
import { SettingDisclosure } from './SettingDisclosure';

type AppearanceSettingProps = { open: boolean; unavailable: boolean; onPress: () => void };

export function AppearanceSetting(row: Readonly<AppearanceSettingProps>) {
  const appearance = useAppearance();
  return (
    <SettingDisclosure
      {...row}
      icon={Moon}
      label="Appearance"
      labelId="appearance-label"
      value={APPEARANCE_LABELS[appearance]}
      hint="System matches this device."
      hintId="appearance-hint"
    >
      <AppearanceChoice labelledBy="appearance-label" describedBy="appearance-hint" className="w-full" />
    </SettingDisclosure>
  );
}

import { AppearanceChoice } from '../../../shared/ui/AppearanceChoice';
import { SettingHint, SettingTitle } from '../../../shared/ui/SettingLabel';

export function AppearanceSetting() {
  return (
    <section
      className="p-4 sm:p-5 @min-[34rem]:grid @min-[34rem]:grid-cols-2 @min-[34rem]:items-center @min-[34rem]:gap-5"
      aria-labelledby="appearance-label"
    >
      <div>
        <SettingTitle id="appearance-label">Appearance</SettingTitle>
        <SettingHint id="appearance-hint">Match your device, or always use light or dark.</SettingHint>
      </div>
      <AppearanceChoice
        labelledBy="appearance-label"
        describedBy="appearance-hint"
        className="mt-4 @min-[34rem]:mt-0 @min-[34rem]:w-full @min-[34rem]:max-w-64 @min-[34rem]:justify-self-end"
      />
    </section>
  );
}

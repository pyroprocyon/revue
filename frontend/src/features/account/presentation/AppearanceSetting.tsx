import { AppearanceChoice } from '../../../shared/ui/AppearanceChoice';
import { SettingHint, SettingTitle } from '../../../shared/ui/SettingLabel';

export function AppearanceSetting() {
  return (
    <section
      className="p-4 sm:p-5 @min-[36rem]:grid @min-[36rem]:grid-cols-2 @min-[36rem]:items-center @min-[36rem]:gap-5"
      aria-labelledby="appearance-label"
    >
      <div>
        <SettingTitle id="appearance-label" prominent>
          Appearance
        </SettingTitle>
        <SettingHint id="appearance-hint">Match your device, or always use light or dark.</SettingHint>
      </div>
      <AppearanceChoice
        labelledBy="appearance-label"
        describedBy="appearance-hint"
        className="mt-3.5 @min-[36rem]:mt-0 @min-[36rem]:w-full @min-[36rem]:max-w-64 @min-[36rem]:justify-self-end"
      />
    </section>
  );
}

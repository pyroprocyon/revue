const LONGEST_ADDRESS = 254;
const LONGEST_LOCAL_PART = 64;
const LOCAL_PART = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i;
const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

/** The address as the server saves it, or undefined when the server's `EmailAddress` would refuse it. */
export function usableEmailAddress(typed: string): string | undefined {
  const address = typed.trim();
  const at = address.indexOf('@');
  const domainLabels = address.slice(at + 1).split('.');
  const usable =
    at > 0 &&
    at <= LONGEST_LOCAL_PART &&
    address.length <= LONGEST_ADDRESS &&
    LOCAL_PART.test(address.slice(0, at)) &&
    domainLabels.length > 1 &&
    domainLabels.every((label) => DOMAIN_LABEL.test(label));
  return usable ? address.toLowerCase() : undefined;
}

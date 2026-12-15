import { useState } from 'react';

export function useListNotice(selecting: boolean) {
  const [notice, setNotice] = useState('');
  if (selecting && notice) setNotice('');
  return [notice, setNotice] as const;
}

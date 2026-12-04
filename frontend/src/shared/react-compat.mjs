export { default } from 'preact/compat';
export * from 'preact/compat';

// The package exports declarative and data routers together. The production bundle uses
// the declarative Router and removes this adapter for the unused data/router transitions.
function unsupportedOptimisticUpdate() {
  throw new Error('Optimistic router transitions require the React data router');
}

export function useOptimistic(state) {
  return [state, unsupportedOptimisticUpdate];
}

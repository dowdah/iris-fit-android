import { FadeIn, FadeInRight, LinearTransition, useReducedMotion } from 'react-native-reanimated';

export function useAppReducedMotion(): boolean {
  return useReducedMotion();
}

export function getListLayoutTransition(reducedMotion: boolean) {
  return reducedMotion ? undefined : LinearTransition.duration(180);
}

export function getCardEnterAnimation(reducedMotion: boolean) {
  if (reducedMotion) return undefined;
  return FadeIn.duration(160);
}

export function getPushEnterAnimation(reducedMotion: boolean) {
  if (reducedMotion) return undefined;
  return FadeInRight.duration(200);
}

export function getDetailEnterAnimation(reducedMotion: boolean) {
  return getPushEnterAnimation(reducedMotion);
}

export function getTabEnterAnimation(reducedMotion: boolean) {
  if (reducedMotion) return undefined;
  return FadeIn.duration(150);
}

import { FadeIn, FadeInDown, FadeInRight, LinearTransition, useReducedMotion } from 'react-native-reanimated';

export function useAppReducedMotion(): boolean {
  return useReducedMotion();
}

export function getListLayoutTransition(reducedMotion: boolean) {
  return reducedMotion ? undefined : LinearTransition.springify().damping(22).stiffness(260);
}

export function getCardEnterAnimation(reducedMotion: boolean, index = 0) {
  if (reducedMotion) return undefined;
  return FadeInDown.duration(220).delay(Math.min(index, 5) * 45);
}

export function getDetailEnterAnimation(reducedMotion: boolean) {
  if (reducedMotion) return undefined;
  return FadeInRight.duration(180);
}

export function getTabEnterAnimation(reducedMotion: boolean) {
  if (reducedMotion) return undefined;
  return FadeIn.duration(150);
}

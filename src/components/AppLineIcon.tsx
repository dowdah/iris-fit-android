import { I18nManager, Image, type ImageSourcePropType } from 'react-native';

const marks = {
  bag: require('../../assets/interface/bag.png'),
  cart: require('../../assets/interface/cart.png'),
  'chevron-right': require('../../assets/interface/chevron-right.png'),
  close: require('../../assets/interface/close.png'),
  heart: require('../../assets/interface/heart.png'),
  history: require('../../assets/interface/history.png'),
  info: require('../../assets/interface/info.png'),
  pin: require('../../assets/interface/pin.png'),
  settings: require('../../assets/interface/settings.png'),
  shield: require('../../assets/interface/shield.png'),
  shop: require('../../assets/interface/shop.png'),
  'try-on': require('../../assets/interface/try-on.png'),
  user: require('../../assets/interface/user.png'),
} satisfies Record<string, ImageSourcePropType>;

export type AppLineIconName = keyof typeof marks;

export default function AppLineIcon({ name, color, size = 24 }: {
  name: AppLineIconName;
  color: string;
  size?: number;
}) {
  return (
    <Image
      accessible={false}
      fadeDuration={0}
      importantForAccessibility="no"
      resizeMode="contain"
      source={marks[name]}
      style={{
        width: size,
        height: size,
        tintColor: color,
        transform: name === 'chevron-right' && I18nManager.isRTL ? [{ scaleX: -1 }] : undefined,
      }}
    />
  );
}

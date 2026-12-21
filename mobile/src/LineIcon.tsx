import { View } from 'react-native';

type Shape = ['line', number, number, number, number] | ['box', number, number, number, number, number] | ['circle', number, number, number];
const icons = {
  home: [['line', 3, 10, 12, 3], ['line', 12, 3, 21, 10], ['line', 6, 9, 6, 21], ['line', 6, 21, 18, 21], ['line', 18, 21, 18, 9], ['line', 10, 21, 10, 15], ['line', 10, 15, 14, 15], ['line', 14, 15, 14, 21]],
  tools: [['box', 3, 5, 18, 15, 3], ['line', 8, 5, 8, 2], ['line', 8, 2, 16, 2], ['line', 16, 2, 16, 5], ['line', 3, 11, 21, 11], ['line', 10, 11, 14, 11]],
  history: [['circle', 3, 3, 18], ['line', 12, 7, 12, 12], ['line', 12, 12, 16, 15]],
  settings: [['circle', 4, 4, 16], ['circle', 9, 9, 6], ['line', 12, 1, 12, 4], ['line', 12, 20, 12, 23], ['line', 1, 12, 4, 12], ['line', 20, 12, 23, 12]],
  battery: [['box', 2, 7, 18, 10, 2], ['line', 22, 10, 22, 14], ['line', 6, 10, 6, 14], ['line', 9, 10, 9, 14], ['line', 12, 10, 12, 14]],
  storage: [['box', 3, 3, 18, 8, 2], ['box', 3, 13, 18, 8, 2], ['circle', 16, 6, 2], ['circle', 16, 16, 2]],
  device: [['box', 6, 2, 12, 20, 3], ['line', 10, 18, 14, 18]],
  bolt: [['line', 13, 2, 5, 13], ['line', 5, 13, 12, 13], ['line', 12, 13, 11, 22], ['line', 11, 22, 20, 10], ['line', 20, 10, 13, 10], ['line', 13, 10, 13, 2]],
  arrow: [['line', 9, 5, 16, 12], ['line', 16, 12, 9, 19]],
  back: [['line', 15, 5, 8, 12], ['line', 8, 12, 15, 19]],
  refresh: [['circle', 4, 4, 16], ['line', 4, 5, 4, 10], ['line', 4, 10, 9, 10]],
  share: [['circle', 3, 10, 5], ['circle', 16, 2, 5], ['circle', 16, 17, 5], ['line', 8, 11, 16, 6], ['line', 8, 13, 16, 18]],
  check: [['line', 4, 12, 10, 18], ['line', 10, 18, 21, 6]],
  info: [['circle', 3, 3, 18], ['line', 12, 10, 12, 17], ['circle', 11, 6, 2]]
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof icons;

export function LineIcon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  const scale = size / 24;
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
    {icons[name].map((shape, index) => {
      if (shape[0] === 'line') {
        const [, x, y, x2, y2] = shape;
        const length = Math.hypot(x2 - x, y2 - y) * scale;
        const angle = Math.atan2(y2 - y, x2 - x) * 180 / Math.PI;
        return <View key={index} style={{ position: 'absolute', backgroundColor: color,
          width: length + scale, height: 1.8 * scale, borderRadius: scale,
          left: (x + x2) * scale / 2 - length / 2, top: (y + y2) * scale / 2 - scale,
          transform: [{ rotate: angle + 'deg' }] }} />;
      }
      const x = shape[1], y = shape[2], w = shape[3];
      const h = shape[0] === 'circle' ? w : shape[4];
      const radius = shape[0] === 'circle' ? w / 2 : shape[5];
      return <View key={index} style={{ position: 'absolute', left: x * scale, top: y * scale,
        width: w * scale, height: h * scale, borderRadius: radius * scale,
        borderWidth: 1.8 * scale, borderColor: color }} />;
    })}
  </View>;
}

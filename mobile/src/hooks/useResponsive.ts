import { useWindowDimensions } from 'react-native';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isLandscape: boolean;
  /** True only on actual tablets (iPad / Android tablets where shortest side >= 600dp). Phones in landscape stay false. */
  isTablet: boolean;
  /** True when on a tablet wide enough for a side navigation rail + 2-column split panes */
  isWideLayout: boolean;
  /** True on large tablets in landscape (>= 1024dp) */
  isExtraWide: boolean;
  horizontalPadding: number;
  gridColumns: number;
}

export function useResponsive(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  const shortestSide = Math.min(width, height);
  const isLandscape = width > height;
  const isTablet = shortestSide >= 600;
  const isWideLayout = isTablet && width >= 768;
  const isExtraWide = isTablet && width >= 1024;

  return {
    width,
    height,
    isLandscape,
    isTablet,
    isWideLayout,
    isExtraWide,
    horizontalPadding: isWideLayout ? 20 : 12,
    gridColumns: isExtraWide ? 3 : isWideLayout ? 2 : 1,
  };
}

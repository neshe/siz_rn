import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { AppColorScheme, ThemeMode } from '../types/field';
import { resolveThemePalette, ThemePalette } from './palettes';

interface ThemeContextValue {
  colors: ThemePalette;
  isDark: boolean;
  themeMode: ThemeMode;
  colorScheme: AppColorScheme;
}

const ThemeContext = createContext<ThemeContextValue>({
  colors: resolveThemePalette('OCEAN', false),
  isDark: false,
  themeMode: 'SYSTEM',
  colorScheme: 'OCEAN',
});

export const SizThemeProvider: React.FC<{
  themeMode: ThemeMode;
  colorScheme: AppColorScheme;
  children: React.ReactNode;
}> = ({ themeMode, colorScheme, children }) => {
  const systemScheme = useColorScheme();
  const isDark =
    themeMode === 'DARK'
      ? true
      : themeMode === 'LIGHT'
        ? false
        : systemScheme === 'dark';

  const value = useMemo<ThemeContextValue>(
    () => ({
      colors: resolveThemePalette(colorScheme, isDark),
      isDark,
      themeMode,
      colorScheme,
    }),
    [colorScheme, isDark, themeMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

import { createTheme } from '@mui/material/styles';
// Side-effect import: merges the X Date Pickers component keys (MuiPickersDay,
// MuiPickersOutlinedInput, ...) into MUI's `Components` theme type.
import type {} from '@mui/x-date-pickers/themeAugmentation';

/**
 * MUI theme mirroring the app's Tailwind palette (see styles.css `@theme`) so
 * MUI components — currently just the X Date Pickers — sit invisibly among
 * the hand-styled Tailwind UI instead of looking like a bolted-on library.
 * Keep these hex values in sync with styles.css if the palette ever changes.
 */
const ink = {
  950: '#09090b',
  900: '#101012',
  800: '#1a1a1e',
  700: '#26262c',
  600: '#3f3f46',
  400: '#8e8e98',
  300: '#b4b4bd',
  100: '#ececf1',
};

const gold = {
  300: '#ecd9a0',
  400: '#ddc06c',
  500: '#d4af37',
  600: '#b3922c',
};

const gain = '#22c55e';
const loss = '#ef4444';

export const muiTheme = createTheme({
  cssVariables: false,
  palette: {
    mode: 'dark',
    background: { default: ink[950], paper: ink[900] },
    primary: { main: gold[500], light: gold[400], dark: gold[600], contrastText: ink[950] },
    text: { primary: ink[100], secondary: ink[400], disabled: ink[600] },
    divider: ink[700],
    success: { main: gain },
    error: { main: loss },
    action: {
      hover: 'rgba(212, 175, 55, 0.08)',
      selected: 'rgba(212, 175, 55, 0.16)',
      disabled: ink[700],
      disabledBackground: ink[800],
    },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  },
  components: {
    MuiPopper: {
      defaultProps: { style: { zIndex: 1400 } },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundColor: ink[900],
          backgroundImage: 'none',
          border: `1px solid ${ink[700]}`,
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: ink[900],
          borderRadius: 12,
          color: ink[100],
          minHeight: 44,
        },
        notchedOutline: { borderColor: ink[700] },
        input: {
          fontSize: '1rem',
          '&::placeholder': { color: ink[600], opacity: 1 },
        },
      },
    },
    // The date pickers' text field uses its own sectioned (accessible) DOM
    // structure — a separate component tree from MuiOutlinedInput above, so it
    // needs its own overrides to pick up the same dark/gold styling.
    MuiPickersOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: ink[900],
          borderRadius: 12,
          minHeight: 44,
        },
        notchedOutline: { borderColor: ink[700] },
        input: { color: ink[100] },
        sectionContent: {
          color: ink[100],
          fontVariantNumeric: 'tabular-nums',
        },
      },
    },
    MuiPickersInputBase: {
      styleOverrides: {
        sectionContent: {
          color: ink[100],
          fontVariantNumeric: 'tabular-nums',
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: {
          color: ink[400],
          '&.Mui-focused': { color: gold[500] },
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          color: ink[400],
          '&:hover': { color: gold[400], backgroundColor: 'rgba(212, 175, 55, 0.08)' },
        },
      },
    },
    MuiPickerDay: {
      styleOverrides: {
        root: {
          color: ink[300],
          fontVariantNumeric: 'tabular-nums',
          '&:hover': { backgroundColor: ink[800] },
          '&.MuiPickerDay-today': {
            borderColor: 'rgba(212, 175, 55, 0.5)',
          },
          '&.Mui-selected': {
            backgroundColor: `${gold[500]} !important`,
            color: `${ink[950]} !important`,
            fontWeight: 600,
          },
          '&.Mui-disabled': { color: ink[700] },
        },
      },
    },
    MuiYearCalendar: {
      styleOverrides: {
        button: {
          color: ink[300],
          fontVariantNumeric: 'tabular-nums',
          '&:hover': { backgroundColor: ink[800] },
          '&.Mui-selected': {
            backgroundColor: `${gold[500]} !important`,
            color: `${ink[950]} !important`,
            fontWeight: 600,
          },
          '&.Mui-disabled': { color: ink[700] },
        },
      },
    },
    MuiPickersCalendarHeader: {
      styleOverrides: {
        root: { color: ink[100] },
        label: { fontWeight: 600 },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          '&.Mui-selected': {
            backgroundColor: 'rgba(212, 175, 55, 0.16)',
            '&:hover': { backgroundColor: 'rgba(212, 175, 55, 0.24)' },
          },
        },
      },
    },
  },
});

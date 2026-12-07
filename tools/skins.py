#!/usr/bin/env python3
"""
skins.py — the look of Alex HQ, defined once, generated into CSS.

    python3 tools/skins.py          writes assets/css/skins.css, prints a contrast report
    python3 tools/skins.py --check  report only; exits non-zero if any text pair is too faint

A skin is a complete set of design tokens: colour (light and dark), type,
shape, borders and elevation. The components in app.css read only tokens,
so a new skin is a new entry here, not new component CSS.

Every colour pair that carries text is checked against WCAG AA (4.5:1) so a
skin cannot ship with grey-on-grey. "faint" is decoration and exempt.
"""
import sys, re, pathlib

OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'css' / 'skins.css'

# --------------------------------------------------------------------------
#  Colour palettes. `hues` = five ink colours: accent first, then four more.
#  They drive: day colours (d1-d4), equipment badges, macro colours, charts.
# --------------------------------------------------------------------------
SKINS = {

  # ---- PAPER ------------------------------------------------------------
  # A field notebook. Warm paper, soft ink, one muted terracotta. Serif headlines,
  # typewriter labels, hairline rules, almost no rounding, no shadows.
  'paper': dict(
    name='Paper', blurb='Warm paper, soft ink, muted terracotta. Serif headlines, fine ruled lines.',
    auto='system',
    light=dict(
      bg='#EEE9DD', bg_sunk='#E0D9C7', surface='#F8F4EA', surface_2='#EAE4D5',
      line='#C9C1AB', line_soft='#DCD5C2',
      ink='#2A2720', ink_2='#4A453B', muted='#686154', faint='#837D6C',
      accent='#9C4A2E', accent_2='#2A2720', on_accent='#FBF5E8',
      good='#2A6747', warn='#8F5300', bad='#A3261B',
      hues=['#9C4A2E', '#3F5C86', '#5E7036', '#74476A', '#8F6A1A'],
    ),
    dark=dict(
      bg='#15130E', bg_sunk='#0E0C08', surface='#1F1C15', surface_2='#29251C',
      line='#3A352A', line_soft='#2D291F',
      ink='#E9E3D4', ink_2='#C6BFAC', muted='#A0997F', faint='#746F5F',
      accent='#E08A68', accent_2='#E9E3D4', on_accent='#1E0D06',
      good='#6FC499', warn='#E3A63D', bad='#F0786C',
      hues=['#E08A68', '#86A4D6', '#A8BE72', '#CC93BC', '#E3A63D'],
    ),
    shared={
      'f-display': "'Newsreader','Iowan Old Style','Palatino Linotype',Georgia,serif",
      'f-body': "'Public Sans',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-mono': "'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,Consolas,monospace",
      'f-num': 'var(--f-display)',
      'w-display': '500', 'ls-display': '-.012em', 'tt-display': 'none', 'st-display': '100%', 'lh-display': '1.08',
      'fs-h1': '32px', 'fs-hero': '44px', 'fs-stat': '27px', 'fs-card': '18px',
      'f-label': 'var(--f-mono)', 'fs-label': '10.5px', 'ls-label': '.14em', 'tt-label': 'uppercase', 'w-label': '500',
      'f-btn': 'var(--f-body)', 'tt-btn': 'none', 'ls-btn': '0', 'w-btn': '600',
      'r-xs': '2px', 'r-sm': '3px', 'r-md': '4px', 'r-lg': '5px', 'r-xl': '6px',
      'r-ctl': '3px', 'r-bar': '1px', 'r-av': '2px', 'r-round': '999px',
      'bd': '1px solid var(--line)', 'bd-soft': '1px solid var(--line-soft)', 'bd-strong': '1px solid var(--ink-2)',
      'sh-card': 'none', 'sh-pop': '0 14px 34px -16px rgba(28,26,21,.30)', 'sh-inset': 'none', 'sh-press': 'none',
      'clay': '0 0 0 1px var(--line)', 'clay-sm': '0 0 0 1px var(--line)', 'clay-in': 'inset 0 0 0 1px var(--line)',
      'clay-press': 'inset 0 0 0 1px var(--ink-2)',
      'focus': '0 0 0 2px var(--accent-1)',
      'bar-h': '6px', 'meter-h': '6px',
      'tabbar-h': '56px', 'tb-inset': '0px', 'tb-bottom': '0px', 'tb-r': '0px',
      'tb-wrap-bg': 'var(--surface)', 'tb-wrap-bd': '1px solid var(--line)', 'tb-in-bg': 'transparent', 'tb-in-bd': 'none', 'tb-sh': 'none',
      'seg-on-bg': 'var(--surface)', 'seg-on-fg': 'var(--ink)', 'seg-on-bd': '1px solid var(--line)',
      'tab-ind': '2px', 'tab-on-bg': 'transparent', 'tab-on-fg': 'var(--accent-1)', 'tab-on-sh': 'none', 'tab-r': '0px',
      'icon-w': '1.5', 'icon-cap': 'round', 'icon-join': 'round',
      'ease-squish': 'cubic-bezier(.2,.7,.2,1)',
      'wash': 'none',
      'grain': "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .1 0 0 0 0 .08 0 0 0 0 .05 0 0 0 .07 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
      'hero-deco': 'none',
      'calm-bg': 'var(--surface-2)', 'calm-fg': 'var(--ink)',
      'sec-rule': '1px solid var(--line)', 'hero-bd': '1px solid var(--line)', 'now-bd': '1px solid var(--line)',
      'scrim': 'color-mix(in srgb, var(--ink) 40%, transparent)', 'scrim-blur': '0px',
      'grip-w': '34px', 'grip-h': '2px',
      'av-s': '28%', 'av-l': '38%',
    },
  ),

  # ---- INSTRUMENT -------------------------------------------------------
  # A gauge cluster, turned down. Charcoal, muted amber, clean sans, monospaced
  # readouts, square corners, graph-paper hero. Built for the gym at night.
  'instrument': dict(
    name='Instrument', blurb='Charcoal with muted amber. Clean sans, mono readouts, near-square corners.',
    auto='dark',
    light=dict(
      bg='#E5E5DE', bg_sunk='#D6D6CD', surface='#F2F2EC', surface_2='#E1E1D8',
      line='#BDBDB1', line_soft='#D2D2C7',
      ink='#24261F', ink_2='#44463D', muted='#62645A', faint='#7A7C72',
      accent='#835418', accent_2='#24261F', on_accent='#FFF7EE',
      good='#1D6633', warn='#8E5200', bad='#B3261B',
      hues=['#8A5A1C', '#2A6AA3', '#3A7A44', '#7A4DA8', '#B0392E'],
    ),
    dark=dict(
      bg='#121310', bg_sunk='#0C0D0B', surface='#1A1B17', surface_2='#232420',
      line='#34362F', line_soft='#292B25',
      ink='#E6E5DC', ink_2='#BDBCB0', muted='#94958A', faint='#72736A',
      accent='#DDA64A', accent_2='#E6E5DC', on_accent='#171000',
      good='#7BDB9B', warn='#F09A55', bad='#F28074',
      hues=['#DDA64A', '#7FB8E8', '#98D49C', '#BFA3EA', '#F28074'],
    ),
    shared={
      'f-display': "'Archivo','Arial Narrow','Helvetica Neue',Arial,sans-serif",
      'f-body': "'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-mono': "'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,Consolas,monospace",
      'f-num': 'var(--f-mono)', 'w-num': '500', 'st-num': '100%', 'ls-num': '-.02em',
      'w-display': '600', 'ls-display': '-.01em', 'tt-display': 'none', 'st-display': '94%', 'lh-display': '1.05',
      'fs-h1': '32px', 'fs-hero': '44px', 'fs-stat': '26px', 'fs-card': '17px',
      'f-label': 'var(--f-mono)', 'fs-label': '10.5px', 'ls-label': '.16em', 'tt-label': 'uppercase', 'w-label': '500',
      'f-btn': 'var(--f-body)', 'tt-btn': 'none', 'ls-btn': '0', 'w-btn': '600',
      'r-xs': '2px', 'r-sm': '3px', 'r-md': '4px', 'r-lg': '6px', 'r-xl': '8px',
      'r-ctl': '4px', 'r-bar': '0px', 'r-av': '2px', 'r-round': '999px',
      'bd': '1px solid var(--line)', 'bd-soft': '1px solid var(--line-soft)', 'bd-strong': '1px solid var(--ink-2)',
      'sh-card': 'none', 'sh-pop': '0 18px 40px -18px rgba(0,0,0,.7)', 'sh-inset': 'none', 'sh-press': 'none',
      'clay': '0 0 0 1px var(--line)', 'clay-sm': '0 0 0 1px var(--line)', 'clay-in': 'inset 0 0 0 1px var(--line)',
      'clay-press': 'inset 0 0 0 1px var(--accent-1)',
      'focus': '0 0 0 1px var(--accent-1), 0 0 0 3px color-mix(in srgb, var(--accent-1) 35%, transparent)',
      'bar-h': '4px', 'meter-h': '4px',
      'tabbar-h': '56px', 'tb-inset': '0px', 'tb-bottom': '0px', 'tb-r': '0px',
      'tb-wrap-bg': 'var(--surface)', 'tb-wrap-bd': '1px solid var(--line)', 'tb-in-bg': 'transparent', 'tb-in-bd': 'none', 'tb-sh': 'none',
      'seg-on-bg': 'var(--surface-2)', 'seg-on-fg': 'var(--accent-1)', 'seg-on-bd': '1px solid var(--accent-1)',
      'tab-ind': '3px', 'tab-on-bg': 'transparent', 'tab-on-fg': 'var(--accent-1)', 'tab-on-sh': 'none', 'tab-r': '0px',
      'icon-w': '1.6', 'icon-cap': 'square', 'icon-join': 'miter',
      'ease-squish': 'cubic-bezier(.2,.7,.2,1)',
      'wash': 'none', 'grain': 'none',
      'hero-deco': 'none',
      'calm-bg': 'var(--surface-2)', 'calm-fg': 'var(--ink)',
      'sec-rule': '1px solid var(--line)', 'hero-bd': '1px solid var(--line)', 'now-bd': '1px solid var(--line)',
      'scrim': 'color-mix(in srgb, #000 52%, transparent)', 'scrim-blur': '0px',
      'grip-w': '28px', 'grip-h': '3px',
      'av-s': '0%', 'av-l': '30%',
    },
  ),

  # ---- POSTER -----------------------------------------------------------
  # Swiss poster, turned down. White, hairline rules, one dusty cobalt.
  # Heavy grotesk, enormous numerals, zero rounding, no shadows anywhere.
  'poster': dict(
    name='Poster', blurb='Clean white, hairline rules, dusty cobalt. Crisp sans, gently squared.',
    auto='system',
    light=dict(
      bg='#F3F3EF', bg_sunk='#E6E6E0', surface='#FFFFFF', surface_2='#EDEDE7',
      line='#C9C9C0', line_soft='#DEDED6',
      ink='#27272B', ink_2='#4A4A4E', muted='#5F5F5A', faint='#82827B',
      accent='#3B4FB0', accent_2='#C9A21B', on_accent='#FFFFFF',
      good='#1F6E47', warn='#8A5000', bad='#B3382C',
      hues=['#3B4FB0', '#B3382C', '#1F6E47', '#4A4A4E', '#8A6A10'],
    ),
    dark=dict(
      bg='#131315', bg_sunk='#0D0D0F', surface='#1B1B1E', surface_2='#242427',
      line='#3A3A3F', line_soft='#2B2B2F',
      ink='#EDEDE8', ink_2='#C9C9C3', muted='#9B9B94', faint='#74746D',
      accent='#93A4F0', accent_2='#E9C94A', on_accent='#0A1030',
      good='#5DCB92', warn='#F0B050', bad='#F2796B',
      hues=['#93A4F0', '#F2796B', '#5DCB92', '#EDEDE8', '#E9C94A'],
    ),
    shared={
      'f-display': "'Archivo','Helvetica Neue',Helvetica,Arial,sans-serif",
      'f-body': "'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-mono': "'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,Consolas,monospace",
      'f-num': 'var(--f-display)',
      'w-display': '600', 'ls-display': '-.022em', 'tt-display': 'none', 'st-display': '100%', 'lh-display': '1.04',
      'fs-h1': '34px', 'fs-hero': '46px', 'fs-stat': '27px', 'fs-card': '18px',
      'f-label': 'var(--f-mono)', 'fs-label': '10.5px', 'ls-label': '.12em', 'tt-label': 'uppercase', 'w-label': '500',
      'f-btn': 'var(--f-body)', 'tt-btn': 'none', 'ls-btn': '0', 'w-btn': '600',
      'r-xs': '3px', 'r-sm': '5px', 'r-md': '7px', 'r-lg': '9px', 'r-xl': '12px',
      'r-ctl': '6px', 'r-bar': '2px', 'r-av': '5px', 'r-round': '999px',
      'bd': '1px solid var(--line)', 'bd-soft': '1px solid var(--line-soft)', 'bd-strong': '1px solid var(--ink-2)',
      'sh-card': 'none', 'sh-pop': '0 14px 32px -18px rgba(0,0,0,.35)', 'sh-inset': 'none', 'sh-press': 'none',
      'clay': '0 0 0 1px var(--line)', 'clay-sm': '0 0 0 1px var(--line)', 'clay-in': 'inset 0 0 0 1px var(--line)',
      'clay-press': 'inset 0 0 0 1px var(--ink-2)',
      'focus': '0 0 0 2px var(--accent-1)',
      'bar-h': '7px', 'meter-h': '7px',
      'tabbar-h': '56px', 'tb-inset': '0px', 'tb-bottom': '0px', 'tb-r': '0px',
      'tb-wrap-bg': 'var(--surface)', 'tb-wrap-bd': '1px solid var(--line)', 'tb-in-bg': 'transparent', 'tb-in-bd': 'none', 'tb-sh': 'none',
      'seg-on-bg': 'var(--surface)', 'seg-on-fg': 'var(--ink)', 'seg-on-bd': '1px solid var(--ink-2)',
      'tab-ind': '0px', 'tab-on-bg': 'var(--accent-tint)', 'tab-on-fg': 'var(--accent-1)', 'tab-on-sh': 'none', 'tab-r': '6px',
      'icon-w': '1.7', 'icon-cap': 'round', 'icon-join': 'round',
      'ease-squish': 'cubic-bezier(.2,.7,.2,1)',
      'wash': 'none', 'grain': 'none',
      'hero-deco': 'none',
      'calm-bg': 'var(--surface-2)', 'calm-fg': 'var(--ink)',
      'sec-rule': '1px solid var(--line)', 'hero-bd': '1px solid var(--line)', 'now-bd': '1px solid var(--line)',
      'scrim': 'color-mix(in srgb, #000 48%, transparent)', 'scrim-blur': '0px',
      'grip-w': '0px', 'grip-h': '0px',
      'av-s': '0%', 'av-l': '12%',
    },
  ),

  # ---- LICHEN -----------------------------------------------------------
  # Calm and warm. Sage ground, deep moss, a little terracotta. Soft serif
  # headlines, rounded but flat, pebble shapes. For the heavy days.
  'lichen': dict(
    name='Lichen', blurb='Sage and moss with a touch of terracotta. Soft serif, rounded, calm.',
    auto='system',
    light=dict(
      bg='#E6EBDF', bg_sunk='#D6DDCB', surface='#F5F8F0', surface_2='#E0E7D6',
      line='#BFC9B2', line_soft='#D2DAC6',
      ink='#26322A', ink_2='#44524A', muted='#5A685B', faint='#758277',
      accent='#3A6B52', accent_2='#A5593B', on_accent='#F3F8EE',
      good='#27704A', warn='#865406', bad='#A8312A',
      hues=['#3A6B52', '#A5593B', '#3D708E', '#7A5A83', '#8E6B12'],
    ),
    dark=dict(
      bg='#101612', bg_sunk='#0B100D', surface='#18201A', surface_2='#212B23',
      line='#344036', line_soft='#27322A',
      ink='#E3EBDF', ink_2='#C0CBBC', muted='#93A293', faint='#677569',
      accent='#8DC6A3', accent_2='#E0916E', on_accent='#0B1A10',
      good='#7BD1A0', warn='#E3AE45', bad='#F28074',
      hues=['#8DC6A3', '#E0916E', '#83B6D4', '#BE97CB', '#DDB650'],
    ),
    shared={
      'f-display': "'Young Serif','Iowan Old Style',Georgia,serif",
      'f-body': "'Karla',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-mono': "'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,Consolas,monospace",
      'f-num': 'var(--f-body)', 'w-num': '700', 'ls-num': '-.02em',
      'w-display': '400', 'ls-display': '-.005em', 'tt-display': 'none', 'st-display': '100%', 'lh-display': '1.12',
      'fs-h1': '31px', 'fs-hero': '42px', 'fs-stat': '26px', 'fs-card': '17px',
      'f-label': 'var(--f-body)', 'fs-label': '11.5px', 'ls-label': '.1em', 'tt-label': 'uppercase', 'w-label': '700',
      'f-btn': 'var(--f-body)', 'tt-btn': 'none', 'ls-btn': '0', 'w-btn': '700',
      'r-xs': '9px', 'r-sm': '12px', 'r-md': '16px', 'r-lg': '20px', 'r-xl': '26px',
      'r-ctl': '14px', 'r-bar': '999px', 'r-av': '50%', 'r-round': '999px',
      'bd': '1px solid var(--line)', 'bd-soft': '1px solid var(--line-soft)', 'bd-strong': '1px solid var(--line)',
      'sh-card': 'none', 'sh-pop': '0 16px 34px -18px rgba(25,35,28,.42)', 'sh-inset': 'none', 'sh-press': 'none',
      'clay': '0 0 0 1px var(--line)', 'clay-sm': '0 0 0 1px var(--line)', 'clay-in': 'inset 0 0 0 1px var(--line)',
      'clay-press': 'inset 0 0 0 1px var(--accent-1)',
      'focus': '0 0 0 2px var(--accent-1)',
      'bar-h': '9px', 'meter-h': '9px',
      'tabbar-h': '62px', 'tb-inset': '14px', 'tb-bottom': '12px', 'tb-r': '22px',
      'tb-wrap-bg': 'transparent', 'tb-wrap-bd': 'none', 'tb-in-bg': 'var(--surface)', 'tb-in-bd': '1px solid var(--line)', 'tb-sh': 'var(--sh-pop)',
      'seg-on-bg': 'var(--surface)', 'seg-on-fg': 'var(--ink)', 'seg-on-bd': '1px solid var(--line)',
      'tab-ind': '0px', 'tab-on-bg': 'var(--accent-tint)', 'tab-on-fg': 'var(--accent-1)', 'tab-on-sh': 'none', 'tab-r': '16px',
      'icon-w': '1.7', 'icon-cap': 'round', 'icon-join': 'round',
      'ease-squish': 'cubic-bezier(.22,.8,.3,1)',
      'wash': 'none', 'grain': 'none',
      'hero-deco': 'none',
      'calm-bg': 'var(--surface-2)', 'calm-fg': 'var(--ink)',
      'sec-rule': 'none', 'hero-bd': '1px solid var(--line)', 'now-bd': '1px solid var(--line)',
      'scrim': 'color-mix(in srgb, var(--ink) 34%, transparent)', 'scrim-blur': '3px',
      'grip-w': '40px', 'grip-h': '4px',
      'av-s': '30%', 'av-l': '40%',
    },
  ),
  # ---- AFTERGLOW --------------------------------------------------------
  # A year-in-review story screen. Near-black ground under film grain, colour
  # only as blurred iridescent light at the edges, type set wide and heavy in
  # one pastel ink per chapter: each tool owns a colour (periwinkle, lime,
  # salmon, aqua, pink), the way each story screen does. Pills, no rules,
  # no shadows, glow instead of elevation. Dark first; the light mode is the
  # same poster printed on lilac-grey paper.
  #   Sampled: ground #1F1F1F (grain included), inks periwinkle #A1A2F5,
  #   salmon #F7948B, lime #CDED74; auras violet #9A87EA, coral #E15D66,
  #   aqua #6CD6E2, lime #B8D56A, deep violet #5B3FD9.
  'afterglow': dict(
    name='Afterglow', blurb='Film grain and iridescent glow. Night is near-black, day is holographic lilac. Wide heavy type, one ink per tool.',
    auto='system',
    # Daytime: the same story printed in daylight. Lilac-white ground, crisp white
    # cards, the edge auras turned into pastel holographic light (lilac, aqua,
    # lime, peach), deep versions of each tool's ink, black pills for "on".
    light=dict(
      bg='#F2F0F9', bg_sunk='#E6E2F2', surface='#FFFFFF', surface_2='#EEEBF7',
      line='#D9D4E8', line_soft='#E7E3F1',
      ink='#16151D', ink_2='#383646', muted='#575468', faint='#7A778C',
      accent='#4D47CC', accent_2='#4A6A0B', on_accent='#FFFFFF',
      good='#3B6A0A', warn='#8A5300', bad='#B42A22',
      hues=['#4D47CC', '#B2392F', '#4A6A0B', '#0F6A84', '#A3336C'],
      hero_bg='#E9E4FB', now_bg='#F1EEFA', tile_bg='#EEEBF7',
      vars={
        'grain': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'160\' height=\'160\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'.95\' numOctaves=\'2\' stitchTiles=\'stitch\'/%3E%3CfeColorMatrix values=\'0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .11 0\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\'/%3E%3C/svg%3E")',
        'wash': 'radial-gradient(125% 40% at 50% 110%, rgb(176 170 255 / .80) 0%, rgb(150 226 238 / .55) 30%, rgb(214 238 150 / .45) 48%, rgb(255 176 162 / .40) 64%, transparent 86%), radial-gradient(72% 26% at 100% -6%, rgb(255 176 162 / .70), rgb(214 238 150 / .30) 45%, transparent 85%), radial-gradient(62% 22% at 0% -6%, rgb(150 226 238 / .60), transparent 80%)',
        'hero-deco': 'radial-gradient(85% 125% at 0% 0%, rgb(192 184 255 / .95), transparent 62%), radial-gradient(70% 115% at 82% -10%, rgb(170 232 244 / .90), transparent 62%), radial-gradient(70% 110% at 105% 105%, rgb(255 186 172 / .95), transparent 62%), radial-gradient(60% 95% at 25% 115%, rgb(222 243 168 / .85), transparent 62%), radial-gradient(45% 70% at 100% 100%, color-mix(in srgb, var(--accent-1) 22%, transparent), transparent 70%)',
        'hero-sh': '0 1px 0 rgb(255 255 255 / .7) inset, 0 22px 44px -26px rgb(77 71 204 / .55)',
        'num-fill': 'linear-gradient(100deg, var(--accent-1) 25%, #2E5FB8 62%, #A3336C 100%)',
        'num-fill-text': 'transparent',
      },
    ),
    # Night: the screens as sent. Near-black under heavy grain, rainbow bands
    # bleeding in at the top and bottom edges, a glowing rim on the hero like
    # the ticket screen, the big number in iridescent chrome.
    dark=dict(
      bg='#1C1C1C', bg_sunk='#141414', surface='#252525', surface_2='#2E2E2E',
      line='#363636', line_soft='#2C2C2C',
      ink='#F3F2F8', ink_2='#CFCDDC', muted='#A4A2B4', faint='#858396',
      accent='#A1A2F5', accent_2='#CDED74', on_accent='#121212',
      good='#CDED74', warn='#F6C46A', bad='#FF7A70',
      hues=['#A1A2F5', '#F7948B', '#CDED74', '#8ED6EE', '#F09AC8'],
      hero_bg='#151515', now_bg='#2A2A2A', tile_bg='#2E2E2E',
      vars={
        'grain': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'160\' height=\'160\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'.95\' numOctaves=\'2\' stitchTiles=\'stitch\'/%3E%3CfeColorMatrix values=\'0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .19 0\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\'/%3E%3C/svg%3E")',
        'wash': 'radial-gradient(125% 40% at 50% 112%, rgb(143 147 255 / .80) 0%, rgb(108 214 226 / .55) 28%, rgb(184 213 106 / .42) 45%, rgb(225 93 102 / .46) 61%, rgb(91 63 217 / .30) 75%, transparent 90%), radial-gradient(72% 26% at 100% -6%, rgb(225 93 102 / .70), rgb(184 213 106 / .34) 42%, rgb(108 214 226 / .26) 62%, transparent 86%), radial-gradient(62% 22% at 0% -6%, rgb(108 214 226 / .42), rgb(143 147 255 / .22) 50%, transparent 85%), radial-gradient(130% 80% at 50% 50%, transparent 58%, rgb(91 63 217 / .12))',
        'hero-deco': 'radial-gradient(74% 104% at 100% 100%, color-mix(in srgb, var(--accent-1) 90%, transparent), color-mix(in srgb, var(--accent-1) 44%, transparent) 40%, transparent 74%), radial-gradient(90% 124% at 100% 100%, transparent 56%, rgb(108 214 226 / .40) 61%, rgb(184 213 106 / .30) 67%, rgb(225 93 102 / .26) 72%, transparent 80%), radial-gradient(52% 74% at 0% 0%, rgb(91 63 217 / .50), transparent 72%)',
        'hero-sh': '0 0 0 1px color-mix(in srgb, var(--accent-1) 42%, transparent), 0 0 30px -6px color-mix(in srgb, var(--accent-1) 55%, transparent), 0 0 70px -14px rgb(91 63 217 / .55)',
        'num-fill': 'linear-gradient(100deg, var(--accent-1) 22%, #8ED6EE 58%, #CDED74 80%, #F7948B 100%)',
        'num-fill-text': 'transparent',
      },
    ),
    # One ink per tool, as each story screen has one: (light, dark). Tools not
    # listed (More, settings) keep the periwinkle above.
    chapters={
      'home':    ('#4D47CC', '#A1A2F5'),   # periwinkle: the opener
      'day':     ('#4A6A0B', '#CDED74'),   # lime
      'fuel':    ('#B2392F', '#F7948B'),   # salmon
      'forge':   ('#0F6A84', '#8ED6EE'),   # aqua
      'clear':   ('#A3336C', '#F09AC8'),   # pink
      'shout':   ('#B2392F', '#F7948B'),
      'ledger':  ('#4A6A0B', '#CDED74'),
      'vale':    ('#A3336C', '#F09AC8'),
      'cryptic': ('#0F6A84', '#8ED6EE'),
      'links':   ('#4A6A0B', '#CDED74'),
    },
    shared={
      'f-display': "'Archivo','Arial Black','Helvetica Neue',Arial,sans-serif",
      'f-body': "'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-mono': "'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,Consolas,monospace",
      'f-num': 'var(--f-display)', 'w-num': '800', 'st-num': '112%', 'ls-num': '-.03em',
      'w-display': '800', 'ls-display': '-.028em', 'tt-display': 'none', 'st-display': '125%', 'lh-display': '1.02',
      'fs-h1': '30px', 'fs-hero': '44px', 'fs-stat': '24px', 'fs-card': '17px',
      'f-label': 'var(--f-display)', 'fs-label': '12px', 'ls-label': '0', 'tt-label': 'none', 'w-label': '700', 'st-label': '112%',
      'f-btn': 'var(--f-body)', 'tt-btn': 'none', 'ls-btn': '0', 'w-btn': '700',
      'ink-display': 'var(--accent-1)', 'eyebrow-fg': 'var(--accent-1)', 'hero-num-fg': 'var(--accent-1)',
      'hero-deco-filter': 'blur(16px)', 'hero-deco-inset': '-24px', 'num-w': 'fit-content',
      'tb-in-bg': 'color-mix(in srgb, var(--surface) 62%, transparent)',
      'r-xs': '10px', 'r-sm': '14px', 'r-md': '18px', 'r-lg': '24px', 'r-xl': '30px',
      'r-ctl': '999px', 'r-bar': '999px', 'r-av': '50%', 'r-round': '999px',
      'bd': '1px solid var(--line-soft)', 'bd-soft': '1px solid var(--line-soft)', 'bd-strong': '1px solid var(--line)',
      'sh-card': 'none', 'sh-pop': '0 24px 60px -24px rgba(0,0,0,.75)', 'sh-inset': 'none', 'sh-press': 'none',
      'clay': '0 0 0 1px var(--line-soft)', 'clay-sm': '0 0 0 1px var(--line-soft)', 'clay-in': 'inset 0 0 0 1px var(--line-soft)',
      'clay-press': 'inset 0 0 0 1px var(--accent-1)',
      'focus': '0 0 0 2px var(--bg), 0 0 0 4px var(--accent-1)',
      'bar-h': '5px', 'meter-h': '8px',
      'tabbar-h': '60px', 'tb-inset': '14px', 'tb-bottom': '10px', 'tb-r': '999px',
      'tb-wrap-bg': 'transparent', 'tb-wrap-bd': 'none',
      'tb-in-bd': '1px solid color-mix(in srgb, var(--ink) 9%, transparent)', 'tb-sh': 'var(--sh-pop)',
      'tb-blur': 'blur(20px) saturate(1.5)',
      'seg-on-bg': 'var(--ink)', 'seg-on-fg': 'var(--bg)', 'seg-on-bd': '1px solid var(--ink)',
      'tab-ind': '0px', 'tab-on-bg': 'var(--accent-tint)', 'tab-on-fg': 'var(--accent-1)', 'tab-on-sh': 'none', 'tab-r': '999px',
      'icon-w': '1.9', 'icon-cap': 'round', 'icon-join': 'round',
      'ease-squish': 'cubic-bezier(.3,1.35,.5,1)',
      'wash-anim': 'aura-drift 40s ease-in-out infinite alternate',
      'calm-bg': 'var(--surface-2)', 'calm-fg': 'var(--ink)',
      'sec-rule': 'none', 'hero-bd': 'none', 'now-bd': '1px solid var(--line-soft)',
      'scrim': 'color-mix(in srgb, #000 55%, transparent)', 'scrim-blur': '10px',
      'grip-w': '36px', 'grip-h': '4px',
      'av-s': '38%', 'av-l': '40%',
    },
  ),
}

DEFAULT = 'paper'

# ============================================================
# Rare skins: won from scratchies (or bought with coins). Each one is built
# from a named 2026 colour or design trend, not picked at random:
#   Teal Hour      WGSN/Coloro Colour of the Year 2026, Transformative Teal
#                  (092-37-14), with A/W 26/27's Wax Paper and Cocoa Powder.
#   Cloud Dancer   Pantone Colour of the Year 2026 (11-4201), set editorial:
#                  type as the design, an expressive serif, one ink accent.
#   Green Glow     WGSN A/W 26/27 Green Glow (057-82-32) on night black, with
#                  "micrographics": grids and tiny technical labels as texture.
#   Photocopy      It's Nice That 2026 "Make me a copy": low-ink greyscale,
#                  toner grain, scan streaks, a biro-blue and red-pen accent.
#   Pop Clay       WGSN S/S 27 Pop Pink and Energy Orange on their Clay
#                  neutral, with claymorphism: soft inflated surfaces.
#   Luminous Blue  (legendary) WGSN/Coloro Colour of the Year 2027
#                  (125-28-38) as liquid chrome, Y2K-wide type, and a
#                  specular highlight that follows tilt or your finger.
# Shared tokens start from Paper's and override what makes each one itself.
# ============================================================

def _grain(rgb, a, freq='.9'):
    return ("url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E"
            f"%3CfeTurbulence type='fractalNoise' baseFrequency='{freq}' numOctaves='2' stitchTiles='stitch'/%3E"
            f"%3CfeColorMatrix values='0 0 0 0 {rgb} 0 0 0 0 {rgb} 0 0 0 0 {rgb} 0 0 0 {a} 0'/%3E%3C/filter%3E"
            "%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")")

def _rare(**shared):
    base = dict(SKINS['paper']['shared'])
    base.update({'wash': 'none', 'grain': 'none', 'hero-deco': 'none'})
    base.update(shared)
    return base

SERIF_IS = "'Instrument Serif','Iowan Old Style',Georgia,serif"
SANS_PS = "'Public Sans',system-ui,-apple-system,'Segoe UI',sans-serif"
MONO = "'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,Consolas,monospace"

SKINS.update({
  'teal': dict(
    name='Teal Hour', blurb='Transformative Teal on wax-paper cream, cocoa accents, a tall expressive serif.',
    auto='system',
    light=dict(
      bg='#F2EBDB', bg_sunk='#E7DEC9', surface='#FBF7EE', surface_2='#EEE6D4',
      line='#D4C9B1', line_soft='#E3DAC6',
      ink='#102A2A', ink_2='#2C4645', muted='#55625D', faint='#78827C',
      accent='#1B5E5C', accent_2='#6B3A2C', on_accent='#F7F1E3',
      good='#2D6A3E', warn='#8A5300', bad='#A8302A',
      hues=['#1B5E5C', '#6B3A2C', '#3C5A8A', '#5F6A1E', '#7A3F66'],
      hero_bg='#1B5E5C', hero_fg='#F7F1E3', now_bg='#E5EEE9', tile_bg='#E3ECE7',
      vars={'hero-deco': 'radial-gradient(70% 120% at 100% 0%, rgb(247 241 227 / .16), transparent 60%), radial-gradient(60% 90% at 0% 110%, rgb(0 0 0 / .18), transparent 70%)'},
    ),
    dark=dict(
      bg='#0C2324', bg_sunk='#081A1B', surface='#123031', surface_2='#183B3C',
      line='#24504F', line_soft='#1B4243',
      ink='#EFE6D2', ink_2='#CFC6B2', muted='#A8B2A8', faint='#7F928B',
      accent='#86CCC3', accent_2='#E2B48A', on_accent='#0A1F1F',
      good='#8FD19E', warn='#E8B25C', bad='#F08B7E',
      hues=['#86CCC3', '#E2B48A', '#9DB8E8', '#C3CC7A', '#D9A0C8'],
      hero_bg='#0A3A39', hero_fg='#EFE6D2', now_bg='#16403F', tile_bg='#1A4645',
      vars={'hero-deco': 'radial-gradient(70% 120% at 100% 0%, rgb(134 204 195 / .22), transparent 60%), radial-gradient(60% 90% at 0% 110%, rgb(226 180 138 / .14), transparent 70%)'},
    ),
    shared=_rare(**{
      'f-display': SERIF_IS, 'f-body': SANS_PS, 'f-num': 'var(--f-display)', 'w-num': '400', 'ls-num': '-.01em',
      'w-display': '400', 'ls-display': '-.01em', 'lh-display': '1.0', 'fs-h1': '38px', 'fs-hero': '54px', 'fs-stat': '32px', 'fs-card': '21px',
      'f-label': 'var(--f-body)', 'fs-label': '10.5px', 'ls-label': '.16em', 'tt-label': 'uppercase', 'w-label': '600',
      'r-xs': '6px', 'r-sm': '10px', 'r-md': '14px', 'r-lg': '18px', 'r-xl': '24px', 'r-ctl': '999px', 'r-bar': '999px', 'r-av': '50%',
      'bd': '1px solid var(--line-soft)', 'sh-card': '0 1px 0 rgb(0 0 0 / .03)',
      'grain': _grain('.08', '.06', '.8'),
      'tabbar-h': '58px', 'tb-inset': '14px', 'tb-bottom': '10px', 'tb-r': '999px', 'tb-wrap-bg': 'transparent', 'tb-wrap-bd': 'none',
      'tb-in-bg': 'color-mix(in srgb, var(--surface) 86%, transparent)', 'tb-in-bd': '1px solid var(--line-soft)', 'tb-sh': '0 14px 30px -18px rgb(16 42 42 / .45)', 'tb-blur': 'blur(16px)',
      'seg-on-bg': 'var(--accent-1)', 'seg-on-fg': 'var(--on-accent)', 'seg-on-bd': '1px solid var(--accent-1)',
      'tab-ind': '0px', 'tab-on-bg': 'var(--accent-tint)', 'tab-on-fg': 'var(--accent-1)', 'tab-r': '999px',
      'sec-rule': 'none', 'hero-bd': 'none',
    }),
  ),
  'cloud': dict(
    name='Cloud Dancer', blurb='Pantone’s 2026 white, set like a magazine: big serif headlines, hairlines, one red.',
    auto='system',
    light=dict(
      bg='#F0EEE9', bg_sunk='#E6E3DC', surface='#F8F7F3', surface_2='#ECEAE4',
      line='#1A1918', line_soft='#D9D6CE',
      ink='#151514', ink_2='#3A3936', muted='#5C5A55', faint='#7E7B75',
      accent='#B3301C', accent_2='#151514', on_accent='#FBF9F5',
      good='#2E6637', warn='#8A5300', bad='#B3301C',
      hues=['#B3301C', '#244E9A', '#3F6B2E', '#6E3E8F', '#8A5A12'],
      hero_bg='#F8F7F3', now_bg='#F8F7F3', tile_bg='#ECEAE4',
    ),
    dark=dict(
      bg='#121211', bg_sunk='#0C0C0B', surface='#1A1A18', surface_2='#232320',
      line='#F0EEE9', line_soft='#34332F',
      ink='#F0EEE9', ink_2='#CFCCC4', muted='#A3A099', faint='#7C7A74',
      accent='#FF7B60', accent_2='#F0EEE9', on_accent='#1A0A06',
      good='#7FCB8B', warn='#E8B25C', bad='#FF7B60',
      hues=['#FF7B60', '#8FB2F2', '#9FCB84', '#C9A2EE', '#E8B25C'],
      hero_bg='#1A1A18', now_bg='#1A1A18', tile_bg='#232320',
    ),
    shared=_rare(**{
      'f-display': SERIF_IS, 'f-body': SANS_PS, 'f-num': 'var(--f-display)', 'w-num': '400', 'ls-num': '-.02em',
      'w-display': '400', 'ls-display': '-.025em', 'lh-display': '.95', 'fs-h1': '46px', 'fs-hero': '64px', 'fs-stat': '34px', 'fs-card': '22px',
      'f-label': 'var(--f-mono)', 'fs-label': '9.5px', 'ls-label': '.22em', 'tt-label': 'uppercase', 'w-label': '500',
      'r-xs': '0px', 'r-sm': '0px', 'r-md': '0px', 'r-lg': '0px', 'r-xl': '0px', 'r-ctl': '0px', 'r-bar': '0px', 'r-av': '0px',
      'bd': '1px solid var(--line-soft)', 'bd-strong': '1px solid var(--line)',
      'sec-rule': '1px solid var(--line)', 'hero-bd': '1px solid var(--line)', 'now-bd': '1px solid var(--line-soft)',
      'grain': _grain('.1', '.04', '.7'),
      'seg-on-bg': 'var(--ink)', 'seg-on-fg': 'var(--bg)', 'seg-on-bd': '1px solid var(--ink)',
      'tab-ind': '2px', 'tab-on-fg': 'var(--ink)',
      'ink-display': 'var(--ink)', 'eyebrow-fg': 'var(--accent-1)',
    }),
  ),
  'glow': dict(
    name='Green Glow', blurb='WGSN’s neon yellow-green on night black. Grids, tiny readouts, condensed caps.',
    auto='dark',
    light=dict(
      bg='#EEF1E6', bg_sunk='#E2E7D6', surface='#FAFBF6', surface_2='#E8ECDD',
      line='#C2CBAE', line_soft='#D9DFCA',
      ink='#10140A', ink_2='#2E3524', muted='#535C45', faint='#727B63',
      accent='#476600', accent_2='#10140A', on_accent='#F4FFE0',
      good='#2F6A12', warn='#875200', bad='#AE2B22',
      hues=['#476600', '#1F5E80', '#7A4A00', '#6B3C86', '#9A2F4A'],
      hero_bg='#10140A', hero_fg='#E9F7C9', now_bg='#E9EFD8', tile_bg='#E3EBCF',
      vars={'wash': 'linear-gradient(rgb(71 102 0 / .06) 1px, transparent 1px) 0 0 / 24px 24px, linear-gradient(90deg, rgb(71 102 0 / .06) 1px, transparent 1px) 0 0 / 24px 24px',
            'hero-deco': 'linear-gradient(rgb(198 242 78 / .10) 1px, transparent 1px) 0 0 / 14px 14px, linear-gradient(90deg, rgb(198 242 78 / .10) 1px, transparent 1px) 0 0 / 14px 14px, radial-gradient(60% 90% at 100% 0%, rgb(198 242 78 / .28), transparent 65%)'},
    ),
    dark=dict(
      bg='#0A0C08', bg_sunk='#060705', surface='#11140E', surface_2='#181C13',
      line='#2A3220', line_soft='#1E2418',
      ink='#E6F0D8', ink_2='#C3CEB2', muted='#98A386', faint='#7B8669',
      accent='#C6F24E', accent_2='#E6F0D8', on_accent='#0A0C08',
      good='#C6F24E', warn='#F2C14E', bad='#FF6F61',
      hues=['#C6F24E', '#6FD3F2', '#F2C14E', '#C9A2FF', '#FF8FAB'],
      hero_bg='#0D100A', now_bg='#151A0F', tile_bg='#1B2213',
      vars={'wash': 'linear-gradient(rgb(198 242 78 / .045) 1px, transparent 1px) 0 0 / 24px 24px, linear-gradient(90deg, rgb(198 242 78 / .045) 1px, transparent 1px) 0 0 / 24px 24px, radial-gradient(90% 40% at 50% 115%, rgb(198 242 78 / .16), transparent 70%)',
            'hero-deco': 'linear-gradient(rgb(198 242 78 / .08) 1px, transparent 1px) 0 0 / 14px 14px, linear-gradient(90deg, rgb(198 242 78 / .08) 1px, transparent 1px) 0 0 / 14px 14px, radial-gradient(60% 90% at 100% 0%, rgb(198 242 78 / .22), transparent 65%)'},
    ),
    shared=_rare(**{
      'f-display': "'Archivo','Arial Narrow','Helvetica Neue',Arial,sans-serif", 'f-body': "'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-num': 'var(--f-mono)', 'w-num': '500', 'st-num': '100%', 'ls-num': '-.03em',
      'w-display': '700', 'ls-display': '.01em', 'tt-display': 'uppercase', 'st-display': '72%', 'lh-display': '.98',
      'fs-h1': '34px', 'fs-hero': '46px', 'fs-stat': '25px', 'fs-card': '17px',
      'f-label': 'var(--f-mono)', 'fs-label': '9.5px', 'ls-label': '.18em', 'tt-label': 'uppercase', 'w-label': '500',
      'f-btn': 'var(--f-mono)', 'tt-btn': 'uppercase', 'ls-btn': '.08em', 'w-btn': '500',
      'r-xs': '1px', 'r-sm': '2px', 'r-md': '3px', 'r-lg': '4px', 'r-xl': '6px', 'r-ctl': '2px', 'r-bar': '0px', 'r-av': '2px',
      'bd': '1px solid var(--line)', 'sec-rule': '1px dashed var(--line)', 'hero-bd': '1px solid var(--accent-1)',
      'focus': '0 0 0 1px var(--bg), 0 0 0 3px var(--accent-1)',
      'seg-on-bg': 'var(--accent-1)', 'seg-on-fg': 'var(--on-accent)', 'seg-on-bd': '1px solid var(--accent-1)',
      'tab-ind': '2px', 'tab-on-fg': 'var(--accent-1)',
      'ink-display': 'var(--ink)', 'eyebrow-fg': 'var(--accent-1)', 'hero-num-fg': 'var(--accent-1)',
    }),
  ),
  'photocopy': dict(
    name='Photocopy', blurb='Low ink. Greyscale, toner grain, scan streaks, typewriter caps, a biro and a red pen.',
    auto='system',
    light=dict(
      bg='#E6E5E0', bg_sunk='#DAD9D3', surface='#F2F1EC', surface_2='#E2E1DB',
      line='#B9B8B1', line_soft='#D3D2CB',
      ink='#161616', ink_2='#363636', muted='#585856', faint='#787875',
      accent='#1F1F1F', accent_2='#2E3FA0', on_accent='#F2F1EC',
      good='#2D5E2D', warn='#7A4F00', bad='#A3241C',
      hues=['#1F1F1F', '#2E3FA0', '#A3241C', '#3D5E2D', '#6A5A2A'],
      hero_bg='#F2F1EC', now_bg='#E9E8E2', tile_bg='#E2E1DB',
      vars={'grain': _grain('0', '.16', '1.2'),
            'wash': 'repeating-linear-gradient(90deg, rgb(0 0 0 / .025) 0 1px, transparent 1px 7px), linear-gradient(180deg, rgb(0 0 0 / .05), transparent 18%, transparent 82%, rgb(0 0 0 / .06))'},
    ),
    dark=dict(
      bg='#111111', bg_sunk='#0B0B0B', surface='#1A1A1A', surface_2='#222222',
      line='#3A3A3A', line_soft='#2A2A2A',
      ink='#E6E5E0', ink_2='#C4C3BE', muted='#9A9995', faint='#777773',
      accent='#E6E5E0', accent_2='#8F9CF0', on_accent='#111111',
      good='#8CC98C', warn='#E0B25C', bad='#F07A70',
      hues=['#E6E5E0', '#8F9CF0', '#F07A70', '#8CC98C', '#D8C07A'],
      hero_bg='#1A1A1A', now_bg='#1F1F1F', tile_bg='#262626',
      vars={'grain': _grain('1', '.12', '1.2'),
            'wash': 'repeating-linear-gradient(90deg, rgb(255 255 255 / .018) 0 1px, transparent 1px 7px)'},
    ),
    shared=_rare(**{
      'f-display': MONO, 'f-body': "'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif", 'f-num': 'var(--f-mono)', 'w-num': '500', 'ls-num': '-.04em',
      'w-display': '500', 'ls-display': '-.02em', 'tt-display': 'uppercase', 'lh-display': '1.05', 'fs-h1': '28px', 'fs-hero': '44px', 'fs-stat': '24px', 'fs-card': '16px',
      'f-label': 'var(--f-mono)', 'fs-label': '10px', 'ls-label': '.12em', 'tt-label': 'uppercase', 'w-label': '400',
      'f-btn': 'var(--f-mono)', 'tt-btn': 'uppercase', 'ls-btn': '.06em', 'w-btn': '500',
      'r-xs': '0px', 'r-sm': '0px', 'r-md': '0px', 'r-lg': '0px', 'r-xl': '0px', 'r-ctl': '0px', 'r-bar': '0px', 'r-av': '0px',
      'bd': '1px solid var(--line)', 'bd-strong': '1.5px solid var(--ink)', 'sec-rule': '1px solid var(--ink)', 'hero-bd': '1.5px solid var(--ink)',
      'sh-card': '2px 2px 0 rgb(0 0 0 / .08)',
      'seg-on-bg': 'var(--ink)', 'seg-on-fg': 'var(--bg)', 'seg-on-bd': '1px solid var(--ink)',
      'tab-ind': '2px', 'tab-on-fg': 'var(--ink)', 'icon-w': '1.6', 'icon-cap': 'square', 'icon-join': 'miter',
      'ink-display': 'var(--ink)',
    }),
  ),
  'clay': dict(
    name='Pop Clay', blurb='WGSN’s Pop Pink and Energy Orange on soft clay. Puffy, rounded, a bit silly.',
    auto='system',
    light=dict(
      bg='#F5E3DC', bg_sunk='#EDD5CB', surface='#FFF5F1', surface_2='#F7E4DD',
      line='#E6C7BB', line_soft='#F0D8CF',
      ink='#2B1814', ink_2='#4D3129', muted='#6E5048', faint='#8E7068',
      accent='#A8380A', accent_2='#AE2A6B', on_accent='#FFF5F1',
      good='#2E6A3A', warn='#8A5300', bad='#B0241C',
      hues=['#A8380A', '#AE2A6B', '#2F6A8A', '#4E6E1E', '#7A4CB0'],
      hero_bg='#FFD9C7', now_bg='#FFE6EF', tile_bg='#FDE0D3',
      vars={'hero-deco': 'radial-gradient(60% 90% at 100% 0%, rgb(255 140 190 / .35), transparent 65%), radial-gradient(50% 80% at 0% 100%, rgb(255 138 76 / .30), transparent 70%)'},
    ),
    dark=dict(
      bg='#1F130F', bg_sunk='#170D0A', surface='#2C1C16', surface_2='#36231C',
      line='#4E3328', line_soft='#3E2920',
      ink='#FCEAE3', ink_2='#E3CEC5', muted='#BBA096', faint='#94796F',
      accent='#FF8F55', accent_2='#FF8DC2', on_accent='#2A0F05',
      good='#8FD19E', warn='#F2C14E', bad='#FF7A70',
      hues=['#FF8F55', '#FF8DC2', '#8EC8F0', '#B9D77A', '#C7A6FF'],
      hero_bg='#3A2118', now_bg='#3A1F2B', tile_bg='#3D261D',
      vars={'hero-deco': 'radial-gradient(60% 90% at 100% 0%, rgb(255 141 194 / .25), transparent 65%), radial-gradient(50% 80% at 0% 100%, rgb(255 143 85 / .22), transparent 70%)'},
    ),
    shared=_rare(**{
      'f-display': "'Bricolage Grotesque','Avenir Next',system-ui,sans-serif", 'f-body': "'Bricolage Grotesque',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-num': 'var(--f-display)', 'w-num': '800', 'ls-num': '-.03em',
      'w-display': '800', 'ls-display': '-.03em', 'lh-display': '1.0', 'fs-h1': '34px', 'fs-hero': '50px', 'fs-stat': '28px', 'fs-card': '18px',
      'f-label': 'var(--f-body)', 'fs-label': '11.5px', 'ls-label': '.02em', 'tt-label': 'none', 'w-label': '700',
      'f-btn': 'var(--f-body)', 'w-btn': '800',
      'r-xs': '10px', 'r-sm': '16px', 'r-md': '22px', 'r-lg': '28px', 'r-xl': '34px', 'r-ctl': '999px', 'r-bar': '999px', 'r-av': '50%',
      'bd': '0px solid transparent', 'bd-soft': '0px solid transparent', 'bd-strong': '0px solid transparent',
      'sh-card': '0 12px 24px -14px rgb(150 60 30 / .35), inset 0 -3px 0 rgb(0 0 0 / .05), inset 0 2px 0 rgb(255 255 255 / .55)',
      'clay': '0 10px 18px -10px rgb(150 60 30 / .4), inset 0 -3px 0 rgb(0 0 0 / .08), inset 0 2px 0 rgb(255 255 255 / .5)',
      'clay-sm': '0 6px 12px -8px rgb(150 60 30 / .4), inset 0 -2px 0 rgb(0 0 0 / .07), inset 0 1px 0 rgb(255 255 255 / .5)',
      'clay-in': 'inset 0 3px 6px rgb(120 50 20 / .18)', 'clay-press': 'inset 0 3px 8px rgb(120 50 20 / .3)',
      'sh-press': 'inset 0 3px 8px rgb(120 50 20 / .25)', 'ease-squish': 'cubic-bezier(.3,1.6,.5,1)',
      'tabbar-h': '62px', 'tb-inset': '14px', 'tb-bottom': '10px', 'tb-r': '999px', 'tb-wrap-bg': 'transparent', 'tb-wrap-bd': 'none',
      'tb-in-bg': 'var(--surface)', 'tb-in-bd': 'none', 'tb-sh': '0 14px 28px -14px rgb(150 60 30 / .5), inset 0 2px 0 rgb(255 255 255 / .5)',
      'seg-on-bg': 'var(--accent-1)', 'seg-on-fg': 'var(--on-accent)', 'seg-on-bd': '0px solid transparent',
      'tab-ind': '0px', 'tab-on-bg': 'var(--accent-tint)', 'tab-on-fg': 'var(--accent-1)', 'tab-r': '999px',
      'sec-rule': 'none', 'hero-bd': 'none', 'now-bd': 'none',
      'ink-display': 'var(--ink)', 'hero-num-fg': 'var(--accent-1)',
    }),
  ),
  'luminous': dict(
    name='Luminous Blue', blurb='Legendary. WGSN’s 2027 colour as liquid chrome. The light moves when you tilt the phone.',
    auto='dark',
    light=dict(
      bg='#E8EDFB', bg_sunk='#DCE3F7', surface='#FFFFFF', surface_2='#EEF2FC',
      line='#C9D3F0', line_soft='#DDE4F7',
      ink='#0A1230', ink_2='#26315A', muted='#4C5680', faint='#6E779C',
      accent='#2343C6', accent_2='#0A1230', on_accent='#FFFFFF',
      good='#1F6A4A', warn='#8A5300', bad='#B0242E',
      hues=['#2343C6', '#9A2E8E', '#0E6E86', '#5E6A12', '#A8441C'],
      hero_bg='#DCE4FF', now_bg='#E4EAFD', tile_bg='#E2E8FD',
      vars={'wash': 'radial-gradient(120% 40% at 50% 110%, rgb(35 67 198 / .16), transparent 70%), radial-gradient(60% 24% at 100% -4%, rgb(160 190 255 / .45), transparent 80%)',
            'hero-deco': 'linear-gradient(115deg, rgb(255 255 255 / 0) 20%, rgb(255 255 255 / .75) 38%, rgb(190 205 255 / .5) 46%, rgb(255 255 255 / 0) 60%), radial-gradient(80% 120% at 100% 100%, rgb(35 67 198 / .28), transparent 70%)',
            'holo': 'radial-gradient(45% 70% at var(--tx, 30%) var(--ty, 20%), rgb(255 255 255 / .55), transparent 62%), conic-gradient(from 200deg at var(--tx, 30%) var(--ty, 20%), rgb(150 180 255 / .0), rgb(150 180 255 / .22), rgb(220 170 255 / .16), rgb(140 230 255 / .2), rgb(150 180 255 / .0))'},
    ),
    dark=dict(
      bg='#050A1C', bg_sunk='#030612', surface='#0C1430', surface_2='#121C3D',
      line='#22305E', line_soft='#18234A',
      ink='#EAF0FF', ink_2='#C5D0F2', muted='#97A3CC', faint='#7682AD',
      accent='#8AAEFF', accent_2='#D2DDFF', on_accent='#050A1C',
      good='#7FD9AE', warn='#F2C66A', bad='#FF8291',
      hues=['#8AAEFF', '#E59AF0', '#7FDCEB', '#C9DE7A', '#FFB08A'],
      hero_bg='#0A1640', now_bg='#11204A', tile_bg='#14234F',
      vars={'wash': 'radial-gradient(120% 45% at 50% 112%, rgb(60 100 255 / .38), transparent 70%), radial-gradient(60% 24% at 100% -6%, rgb(140 170 255 / .30), transparent 80%), radial-gradient(50% 20% at 0% -4%, rgb(210 150 255 / .16), transparent 80%)',
            'hero-deco': 'linear-gradient(115deg, rgb(255 255 255 / 0) 22%, rgb(200 215 255 / .38) 38%, rgb(140 170 255 / .25) 46%, rgb(255 255 255 / 0) 60%), radial-gradient(80% 120% at 100% 100%, rgb(60 100 255 / .55), transparent 70%), radial-gradient(50% 80% at 0% 0%, rgb(210 150 255 / .22), transparent 70%)',
            'holo': 'radial-gradient(45% 70% at var(--tx, 30%) var(--ty, 20%), rgb(220 230 255 / .32), transparent 62%), conic-gradient(from 200deg at var(--tx, 30%) var(--ty, 20%), rgb(120 160 255 / 0), rgb(120 160 255 / .25), rgb(220 150 255 / .18), rgb(110 230 255 / .22), rgb(120 160 255 / 0))'},
    ),
    shared=_rare(**{
      'f-display': "'Unbounded','Arial Black','Helvetica Neue',Arial,sans-serif", 'f-body': "'Public Sans',system-ui,-apple-system,'Segoe UI',sans-serif",
      'f-num': 'var(--f-display)', 'w-num': '700', 'ls-num': '-.03em',
      'w-display': '700', 'ls-display': '-.02em', 'lh-display': '1.02', 'fs-h1': '28px', 'fs-hero': '42px', 'fs-stat': '22px', 'fs-card': '16px',
      'f-label': 'var(--f-display)', 'fs-label': '10px', 'ls-label': '.06em', 'tt-label': 'uppercase', 'w-label': '600',
      'f-btn': 'var(--f-body)', 'w-btn': '700',
      'r-xs': '8px', 'r-sm': '12px', 'r-md': '16px', 'r-lg': '22px', 'r-xl': '28px', 'r-ctl': '999px', 'r-bar': '999px', 'r-av': '50%',
      'bd': '1px solid var(--line-soft)', 'sh-card': '0 1px 0 rgb(255 255 255 / .04) inset, 0 18px 40px -28px rgb(20 40 140 / .6)',
      'hero-bd': '1px solid color-mix(in srgb, var(--accent-1) 40%, transparent)',
      'hero-sh': '0 0 0 1px color-mix(in srgb, var(--accent-1) 30%, transparent), 0 20px 50px -24px rgb(60 100 255 / .6)',
      'grain': _grain('.5', '.05', '.9'),
      'tabbar-h': '60px', 'tb-inset': '14px', 'tb-bottom': '10px', 'tb-r': '999px', 'tb-wrap-bg': 'transparent', 'tb-wrap-bd': 'none',
      'tb-in-bg': 'color-mix(in srgb, var(--surface) 58%, transparent)', 'tb-in-bd': '1px solid color-mix(in srgb, var(--ink) 12%, transparent)',
      'tb-sh': '0 18px 40px -20px rgb(20 40 140 / .6)', 'tb-blur': 'blur(22px) saturate(1.6)',
      'seg-on-bg': 'var(--ink)', 'seg-on-fg': 'var(--bg)', 'seg-on-bd': '1px solid var(--ink)',
      'tab-ind': '0px', 'tab-on-bg': 'var(--accent-tint)', 'tab-on-fg': 'var(--accent-1)', 'tab-r': '999px',
      'sec-rule': 'none', 'hero-num-fg': 'var(--accent-1)', 'eyebrow-fg': 'var(--accent-1)',
      'num-fill': 'linear-gradient(100deg, var(--accent-1) 20%, var(--ink) 48%, var(--accent-1) 76%)', 'num-fill-text': 'transparent', 'num-w': 'fit-content',
      'hero-deco-filter': 'blur(10px)', 'hero-deco-inset': '-16px',
      'scrim': 'color-mix(in srgb, #020515 55%, transparent)', 'scrim-blur': '12px',
    }),
  ),
})

# --------------------------------------------------------------------------
#  Contrast
# --------------------------------------------------------------------------
def rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def lum(c):
    def f(v):
        v /= 255
        return v / 12.92 if v <= .03928 else ((v + .055) / 1.055) ** 2.4
    r, g, b = (f(x) for x in c)
    return .2126 * r + .7152 * g + .0722 * b

def ratio(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + .05) / (lo + .05)

def mix(a, b, pct):          # pct of a over b
    return tuple(round(a[i] * pct + b[i] * (1 - pct)) for i in range(3))

def hx(c):
    return '#%02X%02X%02X' % tuple(c)

HOOKS = {'ink-display': 'var(--ink)', 'eyebrow-fg': 'var(--muted)', 'st-label': '100%',
         'tb-blur': 'none', 'wash-anim': 'none', 'hero-num-fg': 'currentColor',
         'hero-deco-filter': 'none', 'hero-deco-inset': '0px',
         'hero-sh': 'none', 'num-fill': 'none', 'num-fill-text': 'currentColor', 'num-w': 'auto', 'holo': 'none'}

def finish():
    """The big blocks (the hero number panel, the Right-now card, the icon tiles) used to be
    solid accent or black. They are now a light wash of the skin's accent over its surface,
    with normal ink on top, so nothing on a screen shouts. A skin can still set any of
    hero_bg / now_bg / tile_bg (and the _fg) itself."""
    for skin in SKINS.values():
        for k, v in HOOKS.items(): skin['shared'].setdefault(k, v)
        for mode, (hero, now, tile) in (('light', (.09, .12, .15)), ('dark', (.13, .17, .20))):
            p = skin[mode]
            c = {k: rgb(v) for k, v in p.items() if isinstance(v, str) and v.startswith('#')}
            p.setdefault('hero_bg', hx(mix(c['accent'], c['surface'], hero)))
            p.setdefault('hero_fg', p['ink'])
            p.setdefault('now_bg', hx(mix(c['accent'], c['surface'], now)))
            p.setdefault('now_fg', p['ink'])
            p.setdefault('tile_bg', hx(mix(c['accent'], c['surface'], tile)))
            p.setdefault('tile_fg', p['accent'])

def resolve(skin, mode):
    """The concrete colours a skin resolves to, for the checks."""
    p = skin[mode]
    c = {k: rgb(v) for k, v in p.items() if isinstance(v, str) and v.startswith('#')}
    return c

def checks(key, skin):
    bad = []
    for mode in ('light', 'dark'):
        c = resolve(skin, mode)
        sh = skin['shared']
        def pair(label, fg, bg, need=4.5):
            r = ratio(fg, bg)
            if r < need: bad.append(f'{key}/{mode}: {label} {r:.2f} < {need}')
            return r
        pair('faint on surface (secondary numerals)', c['faint'], c['surface'], 3.0)
        pair('faint on bg', c['faint'], c['bg'], 3.0)
        pair('faint on surface-2', c['faint'], c['surface_2'], 3.0)
        pair('ink on bg', c['ink'], c['bg'])
        pair('ink on surface', c['ink'], c['surface'])
        pair('ink-2 on surface', c['ink_2'], c['surface'])
        pair('muted on surface', c['muted'], c['surface'])
        pair('muted on bg', c['muted'], c['bg'])
        pair('muted on surface-2', c['muted'], c['surface_2'])
        pair('accent on surface (text)', c['accent'], c['surface'])
        pair('accent on bg (text)', c['accent'], c['bg'])
        pair('on-accent on accent', c['on_accent'], c['accent'])
        for t in ('good', 'warn', 'bad'):
            pair(f'{t} on surface', c[t], c['surface'])
            pair(f'{t} on its tint', c[t], mix(c[t], c['surface'], .14))
        # tinted accent chip: accent text on accent-tint
        pair('accent on accent-tint', c['accent'], mix(c['accent'], c['surface'], .14))
        # hero / now / tile pairs depend on how the skin points them
        def tok(name):
            if name.replace('-', '_') in c: return c[name.replace('-', '_')]
            v = sh[name]
            m = re.fullmatch(r'var\(--([a-z0-9-]+)\)', v)
            if m:
                k = m.group(1).replace('-', '_')
                k = {'accent_1': 'accent'}.get(k, k)
                if k in c: return c[k]
            if v.startswith('#'): return rgb(v)
            raise KeyError(v)
        for fg, bgk in (('hero-fg', 'hero-bg'), ('now-fg', 'now-bg'), ('calm-fg', 'calm-bg'), ('tile-fg', 'tile-bg')):
            pair(f'{fg} on {bgk}', tok(fg), tok(bgk), 3.0 if fg == 'tile-fg' else 4.5)
        # chapter inks stand in for the accent on their tool's screens
        for app, pair_ in skin.get('chapters', {}).items():
            a = rgb(pair_[0 if mode == 'light' else 1])
            pair(f'{app} ink on surface', a, c['surface'])
            pair(f'{app} ink on bg', a, c['bg'])
            pair(f'on-accent on {app} ink', c['on_accent'], a)
            pair(f'{app} ink on its tint', a, mix(a, c['surface'], .14))
            pair(f'{app} ink on tile', a, c['tile_bg'], 3.0)
            pair(f'{app} ink on hero (big number)', a, c['hero_bg'], 3.0)
        # data hues are used as text on the surface in badges and day labels
        for i, h in enumerate(c_hues(skin, mode)):
            pair(f'hue{i} on surface', h, c['surface'], 3.0)
    return bad

def c_hues(skin, mode):
    return [rgb(h) for h in skin[mode]['hues']]

# --------------------------------------------------------------------------
#  CSS generation
# --------------------------------------------------------------------------
def colour_block(skin, mode):
    p = skin[mode]
    out = []
    names = ['bg', 'bg-sunk', 'surface', 'surface-2', 'line', 'line-soft', 'ink', 'ink-2', 'muted', 'faint',
             'accent-1', 'accent-2', 'on-accent', 'good', 'warn', 'bad']
    src = {'accent-1': 'accent', 'accent-2': 'accent_2'}
    for n in names:
        k = src.get(n, n.replace('-', '_'))
        out.append(f'--{n}:{p[k]};')
    for k in ('hero_bg', 'hero_fg', 'now_bg', 'now_fg', 'tile_bg', 'tile_fg'):
        if k in p: out.append(f"--{k.replace('_', '-')}:{p[k]};")
    h = p['hues']
    for i, v in enumerate(h[:4]): out.append(f'--d{i+1}:{v};')
    out.append(f'--g-barbell:{h[0]}; --g-machine:{h[1]}; --g-cable:{h[2]}; --g-dumbbell:{h[3]}; --g-body:{h[4]};')
    out.append(f'--pro:{h[0]}; --carb:{h[1]}; --fat:{h[4]};')
    out.append(f'--hue-0:{h[0]}; --hue-1:{h[1]}; --hue-2:{h[2]}; --hue-3:{h[3]}; --hue-4:{h[4]};')
    for k, v in p.get('vars', {}).items(): out.append(f'--{k}:{v};')
    out.append(f'color-scheme:{mode};')
    return '\n  '.join(out)

DERIVED = """
  --accent-tint: color-mix(in srgb, var(--accent-1) 14%, var(--surface));
  --good-tint: color-mix(in srgb, var(--good) 14%, var(--surface));
  --warn-tint: color-mix(in srgb, var(--warn) 14%, var(--surface));
  --bad-tint:  color-mix(in srgb, var(--bad) 14%, var(--surface));
  --pro-tint:  color-mix(in srgb, var(--pro) 14%, var(--surface));
  --carb-tint: color-mix(in srgb, var(--carb) 14%, var(--surface));
  --fat-tint:  color-mix(in srgb, var(--fat) 14%, var(--surface));
  --pro-bar:   color-mix(in srgb, var(--pro) 38%, var(--surface));
  --carb-bar:  color-mix(in srgb, var(--carb) 38%, var(--surface));
  --fat-bar:   color-mix(in srgb, var(--fat) 38%, var(--surface));
  --brand-tint: var(--accent-tint);
  --accent-grad: var(--accent-1);
  --brand-grad: var(--accent-1);
  --brand-1: var(--accent-1);
  --clay-tint: none;
  --clay-tint-lg: none;
"""

def shared_block(skin):
    return '\n  '.join(f'--{k}:{v};' for k, v in skin['shared'].items())

def emit():
    css = ['/* GENERATED by tools/skins.py. Do not edit by hand; change the script and rerun. */', '']
    css.append('/* Base tokens: the things no skin changes. */')
    css.append(""":root{
  --ease: cubic-bezier(.32,.72,.28,1);
  --ease-out: cubic-bezier(.16,1,.3,1);
  --fast:.16s; --base:.26s; --slow:.42s;
  --sat: env(safe-area-inset-top, 0px);
  --sab: env(safe-area-inset-bottom, 0px);
  --shell-w: 620px;
}
""")
    for key, skin in SKINS.items():
        # Any element, not just :root, so the settings screen can render a
        # live preview of a skin inside another one.
        sel_light = f'[data-skin="{key}"]'
        sel_dark = f'[data-skin="{key}"][data-theme="dark"]'
        sel_auto = f'[data-skin="{key}"][data-theme="auto"]'
        if key == DEFAULT:
            sel_light += ', :root:not([data-skin])'
            sel_dark += ', :root:not([data-skin])[data-theme="dark"]'
            sel_auto += ', :root:not([data-skin])[data-theme="auto"]'
        css.append(f'/* ---- {skin["name"]}: {skin["blurb"]} */')
        css.append(f'{sel_light}{{\n  {shared_block(skin)}\n  {colour_block(skin, "light")}\n{DERIVED}}}')
        if skin['auto'] == 'dark':
            css.append(f'{sel_dark}, {sel_auto}{{\n  {colour_block(skin, "dark")}\n}}')
        else:
            css.append(f'{sel_dark}{{\n  {colour_block(skin, "dark")}\n}}')
            css.append(f'@media (prefers-color-scheme: dark){{\n{sel_auto}{{\n  {colour_block(skin, "dark")}\n}}\n}}')
        for app, (lt, dk) in skin.get('chapters', {}).items():
            base = f'[data-skin="{key}"][data-app="{app}"]'
            ink = lambda v: f'--accent-1:{v}; --tile-fg:{v};'
            css.append(f'{base}:not([data-theme="dark"]):not([data-theme="auto"]){{ {ink(lt)} }}')
            if skin['auto'] == 'dark':
                css.append(f'{base}[data-theme="dark"], {base}[data-theme="auto"]{{ {ink(dk)} }}')
            else:
                css.append(f'{base}[data-theme="dark"]{{ {ink(dk)} }}')
                css.append(f'@media (prefers-color-scheme: dark){{ {base}[data-theme="auto"]{{ {ink(dk)} }} }}')
                css.append(f'@media (prefers-color-scheme: light){{ {base}[data-theme="auto"]{{ {ink(lt)} }} }}')
        css.append('')
    OUT.write_text('\n'.join(css))

def manifest():
    """The small table the settings screen needs: name, blurb, swatches per mode."""
    rows = []
    for key, s in SKINS.items():
        rows.append((key, s['name'], s['blurb'], s['auto']))
    return rows

finish()

if __name__ == '__main__':
    problems = []
    for k, s in SKINS.items():
        problems += checks(k, s)
    if '--check' not in sys.argv:
        emit()
        print(f'wrote {OUT.relative_to(OUT.parent.parent.parent)} ({OUT.stat().st_size} bytes, {len(SKINS)} skins)')
    if problems:
        print(f'{len(problems)} contrast problem(s):')
        for p in problems: print('  ', p)
        sys.exit(1)
    print('contrast: every text pair passes')

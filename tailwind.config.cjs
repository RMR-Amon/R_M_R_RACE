/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      screens: {
        // phones held sideways: wide but very little height
        short: { raw: '(orientation: landscape) and (max-height: 540px)' },
        // enough height for the long version of a page that does not scroll (the garage)
        tall: { raw: '(min-height: 820px)' },
      },
      // the colours of the game; their values stand in src/index.css (:root)
      colors: {
        // the ground of the pages: the page, a window or card on it, the same under the mouse
        ink: { DEFAULT: 'rgb(var(--ink) / <alpha-value>)', 2: 'rgb(var(--ink-2) / <alpha-value>)', 3: 'rgb(var(--ink-3) / <alpha-value>)' },
        // what is chosen or wants to be seen: pink that goes over into violet
        brand: Object.fromEntries([200, 300, 400, 500, 600, 700].map((n) => [n, `rgb(var(--brand-${n}) / <alpha-value>)`])),
      },
      // hard edges as in the logo
      borderRadius: { xl: '0.55rem', '2xl': '0.75rem', '3xl': '1rem' },
      fontFamily: {
        display: ['"Russo One"', 'system-ui', 'sans-serif'],
        body: ['Nunito', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        floaty: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
        pop: { '0%': { transform: 'scale(0.4)', opacity: '0' }, '60%': { transform: 'scale(1.15)', opacity: '1' }, '100%': { transform: 'scale(1)', opacity: '1' } },
        shine: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        slideUp: { '0%': { transform: 'translateY(24px)', opacity: '0' }, '100%': { transform: 'translateY(0)', opacity: '1' } },
        fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        // the intro's start screen: a slow push into the still, a breathing call, light running along a line
        kenburns: { '0%': { transform: 'scale(1.06) translate(0, 0)' }, '100%': { transform: 'scale(1.16) translate(-1.5%, -1%)' } },
        breath: { '0%,100%': { opacity: '0.45' }, '50%': { opacity: '1' } },
        streak: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(300%)' } },
        // a glint over the menu's title, then a long pause
        sweep: { '0%': { backgroundPosition: '150% 0' }, '30%,100%': { backgroundPosition: '-100% 0' } },
      },
      animation: {
        floaty: 'floaty 3s ease-in-out infinite',
        pop: 'pop 0.45s cubic-bezier(.2,.9,.3,1.3) both',
        shine: 'shine 3s linear infinite',
        slideUp: 'slideUp 0.4s ease-out both',
        fadeIn: 'fadeIn 0.35s ease-out both',
        kenburns: 'kenburns 16s ease-in-out infinite alternate',
        breath: 'breath 2.4s ease-in-out infinite',
        streak: 'streak 2.2s cubic-bezier(.6,0,.4,1) infinite',
        sweep: 'sweep 7s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

const VALUE = "is not taken from the design system";
const KIND = "is not made for";
const SIDE = "is the wrong side";
const NOWHERE = "is declared nowhere";
const RULE = "no rule has it";
const WIDTH = "is no breakpoint";
const TEXT = "too low to read";
const BROWSER = "the browser chooses it";

/**
 * What the check has to report about the planted mistakes, each exactly once, and nothing else: a part of what stands before
 * " :: " in a finding, and one of what stands behind it. A mistake of two lines is one that Tailwind writes in two ways.
 */
export const EXPECTED: readonly (readonly [mark: string, reason: string])[] = [
  // Classes with a value in brackets
  [".bg-[#fe0102] ", VALUE],
  [".bg-primary/50 { background-color: rgba(", VALUE],
  [".bg-primary/50 { background-color: color-mix(", VALUE],
  [".p-[13px] ", VALUE],
  [".px-[10%] ", VALUE],
  [".gap-[10%] ", VALUE],
  [".mb-[10%] ", VALUE],
  [".mt-[calc(var(--spacing-4)*1.7)] ", VALUE],
  [".w-[calc(var(--spacing-4)*7)] ", VALUE],
  [".w-[372px] ", VALUE],
  [".w-[37%] ", VALUE],
  [".h-[43vw] ", VALUE],
  [".grid-cols-[1.7fr_1fr] ", VALUE],
  [".scale-[2] ", VALUE],
  [".rotate-[7deg] ", VALUE],
  [".text-[15px] ", VALUE],
  [".[font-size:larger] ", VALUE],
  [".font-[650] ", VALUE],
  [".font-[Georgia] ", VALUE],
  [".leading-[1.5] { --tw-leading: ", VALUE],
  [".leading-[1.5] { line-height: ", VALUE],
  [".[line-height:2] ", VALUE],
  [".[outline-width:thin] ", VALUE],
  [".rounded-[7px] ", VALUE],
  [".shadow-[0_2px_4px_red] ", VALUE],
  [".[--mine:0.4] ", VALUE],
  // Classes that need no token
  [".border-3 ", VALUE],
  [".opacity-45 ", VALUE],
  [".duration-2000 { --tw-duration: ", VALUE],
  [".duration-2000 { transition-duration: ", VALUE],
  [".brightness-125 ", VALUE],
  // In a state, and at a width
  [".hover:p-[19px]:hover ", VALUE],
  ["713px", WIDTH],
  ["333px", WIDTH],
  // Tokens
  [".p-(--text-3xl) ", KIND],
  [".text-(length:--spacing-4) ", KIND],
  [".rounded-(--spacing-3) ", KIND],
  [".m-(--radius-card) ", KIND],
  [".py-(--color-ink) ", KIND],
  [".font-(family-name:--font-weight-heading) ", KIND],
  [".font-(--font-heading) ", KIND],
  [".text-(length:--text-sm--line-height) ", KIND],
  [".[--color-ink:#123456] ", "gives a token another value"],
  [".bg-(--color-nope) ", NOWHERE],
  // Classes without a rule
  ['class "bg-white"', RULE],
  ['class "button-large"', RULE],
  // Sides
  [".pl-4 ", SIDE],
  [".-left-2 ", SIDE],
  [".border-r ", SIDE],
  [".rounded-l-card { border-top-left-radius: ", SIDE],
  [".rounded-l-card { border-bottom-left-radius: ", SIDE],
  [".text-left ", SIDE],
  [".[inset:0_auto_0_0] ", SIDE],
  // Texts
  ["<p> shows ", TEXT],
  ["<input> shows rgb", TEXT],
  ["<textarea>::placeholder shows ", TEXT],
  ["<em> shows ", TEXT],
  ["<strong> shows ", TEXT],
  // What the browser chooses
  ["<progress> shows { accent-color: ", BROWSER],
  ["<mark> shows { background-color: ", BROWSER],
  ["<path> shows { fill: ", BROWSER],
  // Attributes
  ["<i> style { padding: 21px }", VALUE],
  ["<i> style { background: url() orchid }", VALUE],
  ["<path> { fill: #fe0506 }", VALUE],
  ["<path> { stroke: tomato }", VALUE],
  ["<table> { bgcolor: #fe0708 }", VALUE],
  ["<font>", "of its own"],
  ["<style> media (min-width: 714px)", WIDTH],
  // Scripts
  ["<i> style { color: teal }", VALUE],
  ['class "text-red-600"', RULE],
  ["#by-sheet ", VALUE],
  ["<b> shows { color: rgb(128, 0, 128) }", BROWSER],
  ["i { margin: 22px }", VALUE],
  // Stylesheets
  ["https://example.com/other.css", "cannot be read"],
  [".in-stylesheet ", VALUE],
  [".in-stylesheet:hover ", VALUE],
  [".in-apply ", VALUE],
  [".in-alpha { color: rgba(", VALUE],
  [".in-alpha { color: color-mix(", VALUE],
  [".in-variable ", NOWHERE],
  [".in-shorthand ", SIDE],
  ["777px", WIDTH],
  ["@keyframes in-keyframes ", VALUE],
  ["h6 { letter-spacing: 3px }", VALUE],
  ["{ --color-stray: #fe0910 }", VALUE],
  ["{ --radius-card: 5px }", "gives a token another value"],
  // What each framework writes in its own way: a CSS module, a style of the page, a class put together, a style attribute
  ["_planted", VALUE],
  [".scoped", VALUE],
  ['class "text-red-500"', RULE],
  ["<i> style { margin-top: 24px }", VALUE],
  // A page without the design system
  ["/bare.html: <body>", "no background"],
  ["/bare.html: <html> shows { color: rgb(0, 0, 0) }", BROWSER],
  ["/bare.html: <html> shows { font-family: ", BROWSER],
];

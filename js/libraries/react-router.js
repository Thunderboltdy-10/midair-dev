// What the router for React does, in the same way as in react.js. Where the page is (`address`) is kept outside of the program, and the routes say what is shown there.
import { react } from './react.js';
const { model: base } = react['react'];
const model = base + `
/** All routes count, whichever of them is shown now: the page can be anywhere. */
function Router(props) { const e = { $whole: (field) => $tie('router', 1, [props.basename], { shown: inside(props.children, field) }) }; return e; }
function Routes(props) { return props.children; }
function Route(props) { $ask('a route', props.path, props.index, props.caseSensitive); const e = { $whole: (field) => $tie('route', 0, [props.path, props.index, props.caseSensitive], { shown: inside(props.element, field), more: inside(props.children, field) }) }; return e; }
function Outlet() { return keeper(); }
function Navigate(props) { $wait(); if ($event()) $ask('go to', props.to, props.replace, props.state); return null; }
function Link(props) { return place(props, props.children); }
/** A link, and what is in it. */
function place(props, c) {
  const e = { $whole: (field) => {
    const el = $ask('createElement'), all = $any(props); happens(all); attach(props.ref, el); $wait(); if ($event()) $ask('go to', props.to, props.replace, props.state);
    $ask('show attribute', el, $work('as the page has it', all)); $ask('show a class', el, $work('as the page has it', props.className)); const shown = $work('as the page has it', c); $ask('show text', shown); $ask('show tree', shown);
    return $tie('link', 0, [], { shown: inside(c, field) });
  } }; return e;
}
function NavLink(props) {
  const how = $ask('where it is', props.to, props.end), name = typeof props.className === 'function' ? $function(props.className)(how) : $other(props.className), look = typeof props.style === 'function' ? $function(props.style)(how) : $other(props.style);
  $ask('show a class', $work('as the page has it', name), $work('as the page has it', look)); return place(props, typeof props.children === 'function' ? $function(props.children)(how) : $other(props.children));
}
function useLocation() { return $ask('where it is'); }
function useParams() { return $ask('what the route says'); }
function useMatch(path) { return $ask('what the route says', path); }
function useHref(to) { return $work('a link', $ask('where it is'), to); }
function useNavigate() { return (to, how) => { $ask('go to', to, how); }; }
function useSearchParams(first) { return [$ask('where it is', first), (next, how) => { $ask('go to', typeof next === 'function' ? $function(next)($ask('where it is')) : $other(next), how); }]; }
function worked(a, b) { return $ask('worked out', a, b); }
`;
const names = { HashRouter: 'Router', BrowserRouter: 'Router', generatePath: 'worked', createSearchParams: 'worked', matchPath: 'worked' };
for (const n of 'Routes Route Outlet Navigate Link NavLink useLocation useParams useMatch useHref useNavigate useSearchParams'.split(' ')) names[n] = n;
const ask = (reads, writes, more) => ({ looks: 1, calm: 1, reads, writes, ...more });
export const router = { 'react-router-dom': { names, model, asks: {
  'a route': ask([], ['routes']), 'go to': ask([], ['address']), 'where it is': ask(['address'], [], { gives: 'data' }), 'what the route says': ask(['address', 'routes'], [], { gives: 'data' }), 'worked out': ask([], [], { gives: 'data' }), 'show a class': ask([], ['classes', 'attributes', 'styles']),
} } };

import * as R from 'react/jsx-runtime';
import { pick } from './swap.js';
export const Fragment = R.Fragment;
export const jsx = (type, props, key) => R.jsx(pick(type), props, key);
export const jsxs = (type, props, key) => R.jsxs(pick(type), props, key);
export const jsxDEV = (type, props, key) => R.jsx(pick(type), props, key);

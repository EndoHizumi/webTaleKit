// storejs (localStorage) is not available outside the browser; the native
// platform provides its own store, so this is never called.
const storejs = () => ({})
storejs.set = () => {}
storejs.get = () => undefined
storejs.remove = () => {}
export default storejs

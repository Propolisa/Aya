// Vue's reactivity as a game needs it: none (the runtime bundle aliases 'vue' here)
export const shallowRef = (value) => ({ value }), ref = shallowRef, reactive = (o) => o, shallowReactive = reactive;
export const watch = () => () => {}, watchEffect = watch;

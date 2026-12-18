declare module '@vue/runtime-core' {
  interface ComponentCustomProps {
    draggable?: boolean
  }
}

// 必须让这个文件成为模块（有 import/export），否则上面的 declare module 是
// 「声明一个同名模块」而不是「扩展已有模块」，会覆盖 @vue/runtime-core 的导出，
// 导致所有从 vue 导入的 ref/computed 等类型都消失。
export {}

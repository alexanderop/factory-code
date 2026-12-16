// The parent repository also checks this entry point with plain TypeScript.
declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent;
  export default component;
}

declare module '../../../legacy-toolbox/js/tools/*.js' {
  const tool: {
    render: (container: HTMLElement) => void | Promise<void>;
    destroy?: () => void;
  };
  export default tool;
}

declare module '../../../legacy-toolbox/css/*.css' {}

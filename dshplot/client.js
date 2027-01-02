window.__ModuleLoader__.load({
  id: 'dshplot',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'dshplot';
    const dicts = {
      zh: {
        'open.label': 'DSHPlot LTS',
        'open.title': '打开 DSHPlot LTS 启动页（新标签页）',
      },
      en: {
        'open.label': 'DSHPlot LTS',
        'open.title': 'Open DSHPlot LTS start page (in a new tab)',
      },
    };

    const style = `
.dshplot-trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 2px 12px 2px 3px;
  border: 1px solid rgba(31, 107, 168, 0.28);
  border-radius: 9px;
  /* 颜色固定，不跟随 DSH 外观/皮肤的主题变量；!important 压过皮肤的 a:hover 着色。 */
  background: linear-gradient(135deg, #dce9f3 0%, #eef5fa 100%);
  color: #1b4f72 !important;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  cursor: pointer;
  user-select: none;
  box-shadow: 0 1px 2px rgba(9, 24, 40, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.10);
  transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}
.dshplot-trigger:hover {
  background: linear-gradient(135deg, #cfe1ef 0%, #e4f0f9 100%);
  border-color: rgba(31, 107, 168, 0.45);
  box-shadow: 0 2px 6px rgba(9, 24, 40, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.14);
}
.dshplot-trigger:active {
  background: linear-gradient(135deg, #c2d9eb 0%, #dbeaf6 100%);
}
.dshplot-trigger:focus-visible {
  outline: 2px solid var(--dsw-alias-state-focus-ring);
  outline-offset: 2px;
}
.dshplot-badge {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  border-radius: 6px;
  background: linear-gradient(180deg, #1f6ba8 0%, #0f3b5f 100%);
  color: #ffffff;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.20), 0 1px 2px rgba(0, 0, 0, 0.28);
}
.dshplot-label {
  letter-spacing: 0.2px;
}
`;

    function PlotIcon() {
      return h(
            'svg',
            {
              width: 15,
              height: 15,
              viewBox: '0 0 24 24',
              fill: 'none',
              stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('path', { d: 'M4 19V5M4 19H20' }),
        h('path', { d: 'M7 17c2.6-0.6 2.4-6 5-6 2.2 0 2.6 2.6 5-4.5', stroke: '#8fd6f3' }),
        h('circle', { cx: 12, cy: 11, r: 2.5, stroke: 'currentColor' }),
        h('circle', { cx: 12, cy: 11, r: 0.9, fill: 'currentColor', stroke: 'none' }),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dicts), 'dshplot: dictionaries');
        const t = ctx.locale.bind(NS);

        function DshPlotButton() {
          // 相对地址在 DSH 桌面版的 dsh-app:// 页面下不会走 HTTP 路由，
          // 因此向宿主插件取启动页的绝对地址；端口跟着插件配置走。
          const [href, setHref] = React.useState(null);
          React.useEffect(() => {
            let active = true;
            fetch('/dshplot/config', { cache: 'no-store' })
              .then((response) => (response.ok ? response.json() : null))
              .then((config) => {
                if (active && config && typeof config.startUrl === 'string') {
                  setHref(config.startUrl);
                }
              })
              .catch(() => {});
            return () => {
              active = false;
            };
          }, []);
          return h(
            React.Fragment,
            null,
            h('style', null, style),
            h(
              'a',
              {
                className: 'dshplot-trigger',
                href: href ?? undefined,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: t('open.title'),
                'aria-label': t('open.title'),
                onClick: href ? undefined : (event) => event.preventDefault(),
              },
              h('span', { className: 'dshplot-badge' }, h(PlotIcon)),
              h('span', { className: 'dshplot-label' }, t('open.label')),
            ),
          );
        }

        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'dshplot-open',
              order: 40,
            },
            DshPlotButton,
          ),
        );
      },
    };
  },
});

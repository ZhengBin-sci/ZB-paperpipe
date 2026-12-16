window.__ModuleLoader__.load({
  id: 'dshplot',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'dshplot';
    const dicts = {
      zh: {
        'open.label': 'DSHPlot',
        'open.title': '打开 DSHPlot（WebPlotDigitizer，新标签页）',
      },
      en: {
        'open.label': 'DSHPlot',
        'open.title': 'Open DSHPlot (WebPlotDigitizer in a new tab)',
      },
    };

    const style = `
.dshplot-trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 2px 12px 2px 3px;
  border: 1px solid rgba(143, 214, 243, 0.32);
  border-radius: 9px;
  background: linear-gradient(135deg, rgba(31, 107, 168, 0.20) 0%, rgba(143, 214, 243, 0.07) 100%);
  color: var(--dsw-alias-label-primary);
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
  background: linear-gradient(135deg, rgba(31, 107, 168, 0.30) 0%, rgba(143, 214, 243, 0.14) 100%);
  border-color: rgba(143, 214, 243, 0.55);
  box-shadow: 0 2px 6px rgba(9, 24, 40, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.14);
}
.dshplot-trigger:active {
  background: linear-gradient(135deg, rgba(31, 107, 168, 0.36) 0%, rgba(143, 214, 243, 0.18) 100%);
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
          // 与 cordis.patch.yml 的 port 保持一致（默认 18080）。
          // 直接进中文页面（WPD 的界面语言是独立页面，如 index.zh_CN.html）。
          const href = 'http://127.0.0.1:18080/index.zh_CN.html';
          return h(
            React.Fragment,
            null,
            h('style', null, style),
            h(
              'a',
              {
                className: 'dshplot-trigger',
                href,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: t('open.title'),
                'aria-label': t('open.title'),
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

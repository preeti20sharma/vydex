/**
 * Editor for the dynamic "video" block. No build step: plain wp.* globals. The editor stores the
 * attributes only; the server renders the iframe with a fresh OTP on every page view (the same
 * render callback as the [vaultstream] shortcode), so nothing secret is ever saved in the post.
 */
(function (wp) {
  var el = wp.element.createElement;
  var __ = wp.i18n.__;
  var blockEditor = wp.blockEditor;
  var components = wp.components;

  wp.blocks.registerBlockType('vaultstream/video', {
    edit: function (props) {
      var a = props.attributes;
      var set = props.setAttributes;
      var valid = /^[A-Za-z0-9_-]{1,64}$/.test(a.videoId || '');
      return el(
        'div',
        blockEditor.useBlockProps(),
        el(
          blockEditor.InspectorControls,
          null,
          el(
            components.PanelBody,
            { title: __('Player', 'vaultstream') },
            el(components.TextControl, {
              label: __('Player profile id', 'vaultstream'),
              help: __('Empty uses the default from Settings.', 'vaultstream'),
              value: a.player,
              onChange: function (v) {
                set({ player: v.replace(/[^0-9]/g, '') });
              },
            }),
            el(components.SelectControl, {
              label: __('Aspect ratio', 'vaultstream'),
              value: a.ratio,
              options: [
                { label: '16:9', value: '16:9' },
                { label: '4:3', value: '4:3' },
                { label: '1:1', value: '1:1' },
                { label: '9:16', value: '9:16' },
              ],
              onChange: function (v) {
                set({ ratio: v });
              },
            }),
            el(components.ToggleControl, {
              label: __('Viewer watermark', 'vaultstream'),
              help: __('Off follows Settings when left untouched.', 'vaultstream'),
              checked: a.watermark !== false,
              onChange: function (v) {
                set({ watermark: v });
              },
            }),
          ),
        ),
        el(
          components.Placeholder,
          {
            icon: 'video-alt3',
            label: __('Protected video', 'vaultstream'),
            instructions: __(
              'Paste the video id from the dashboard. The player appears on the published page.',
              'vaultstream',
            ),
          },
          el(components.TextControl, {
            label: __('Video id', 'vaultstream'),
            value: a.videoId,
            onChange: function (v) {
              set({ videoId: v.trim() });
            },
          }),
          el(components.TextControl, {
            label: __('Title (for screen readers)', 'vaultstream'),
            value: a.title,
            onChange: function (v) {
              set({ title: v });
            },
          }),
          a.videoId && !valid
            ? el('p', { role: 'alert' }, __('That is not a valid video id.', 'vaultstream'))
            : null,
        ),
      );
    },
    save: function () {
      return null;
    },
  });
})(window.wp);

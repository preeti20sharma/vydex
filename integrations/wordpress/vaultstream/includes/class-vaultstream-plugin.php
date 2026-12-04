<?php
/**
 * Wires the plugin into WordPress.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Hooks: translations, the shortcode, the block and the settings page.
 */
final class Vaultstream_Plugin {

	public static function boot(): void {
		add_action( 'init', array( self::class, 'init' ) );
		if ( is_admin() ) {
			Vaultstream_Settings::register();
		}
	}

	public static function init(): void {
		load_plugin_textdomain( 'vaultstream', false, dirname( plugin_basename( VAULTSTREAM_FILE ) ) . '/languages' );
		add_shortcode( 'vaultstream', array( Vaultstream_Embed::class, 'shortcode' ) );
		self::register_block();
	}

	/** A dynamic block: the editor stores attributes only, the server renders the iframe. */
	private static function register_block(): void {
		if ( ! function_exists( 'register_block_type' ) ) {
			return;
		}
		wp_register_script(
			'vaultstream-block-editor',
			plugins_url( 'blocks/video/index.js', VAULTSTREAM_FILE ),
			array( 'wp-blocks', 'wp-element', 'wp-components', 'wp-block-editor', 'wp-i18n' ),
			VAULTSTREAM_VERSION,
			true
		);
		wp_set_script_translations( 'vaultstream-block-editor', 'vaultstream', VAULTSTREAM_DIR . '/languages' );
		register_block_type(
			VAULTSTREAM_DIR . '/blocks/video',
			array(
				'editor_script'   => 'vaultstream-block-editor',
				'render_callback' => array( Vaultstream_Embed::class, 'block' ),
			)
		);
	}
}

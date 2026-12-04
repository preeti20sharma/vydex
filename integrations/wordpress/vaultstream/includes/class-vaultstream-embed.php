<?php
/**
 * Renders a video: the [vaultstream] shortcode and the dynamic block share this callback.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The render callback.
 */
final class Vaultstream_Embed {

	/**
	 * Shortcode attributes and their defaults.
	 *
	 * @return array<string, string>
	 */
	public static function defaults(): array {
		return array(
			'id'           => '',
			'player'       => '',
			'ttl'          => '',
			'watermark'    => '',
			'ratio'        => '16:9',
			'title'        => '',
			'autoplay'     => '',
			'primarycolor' => '',
			'class'        => '',
		);
	}

	/**
	 * [vaultstream id="VIDEO_ID" player="3" ttl="600" watermark="off" ratio="4:3" title="..."].
	 *
	 * @param array<string, mixed>|string $atts Shortcode attributes.
	 */
	public static function shortcode( $atts ): string {
		$atts = shortcode_atts( self::defaults(), is_array( $atts ) ? $atts : array(), 'vaultstream' );
		return self::render( $atts );
	}

	/**
	 * The block's render callback (attributes use the same names as the shortcode).
	 *
	 * @param array<string, mixed> $attributes Block attributes.
	 */
	public static function block( array $attributes ): string {
		$atts = array(
			'id'        => (string) ( $attributes['videoId'] ?? '' ),
			'player'    => (string) ( $attributes['player'] ?? '' ),
			'ratio'     => (string) ( $attributes['ratio'] ?? '16:9' ),
			'title'     => (string) ( $attributes['title'] ?? '' ),
			'watermark' => isset( $attributes['watermark'] ) ? ( $attributes['watermark'] ? 'on' : 'off' ) : '',
		);
		return self::render( array_merge( self::defaults(), $atts ) );
	}

	/**
	 * The signed-in viewer as watermark variables, or null for visitors.
	 *
	 * @return array{id: string, name: string, email: string}|null
	 */
	public static function viewer(): ?array {
		$user = wp_get_current_user();
		if ( ! $user || ! $user->exists() ) {
			return null;
		}
		return array(
			'id'    => (string) $user->ID,
			'name'  => (string) $user->display_name,
			'email' => (string) $user->user_email,
		);
	}

	/**
	 * Mint an OTP and return the iframe, or an error box.
	 *
	 * @param array<string, string> $atts         Normalized attributes.
	 * @param Vaultstream_Api|null  $api          Defaults to one built from the settings.
	 * @param array|null|false      $viewer       Defaults to the current user (false = look it up).
	 */
	public static function render( array $atts, ?Vaultstream_Api $api = null, $viewer = false ): string {
		// Each page view needs its own OTP: ask page caches not to store this page.
		if ( ! defined( 'DONOTCACHEPAGE' ) ) {
			define( 'DONOTCACHEPAGE', true );
		}
		$settings = Vaultstream_Settings::get();
		$api    ??= new Vaultstream_Api( $settings, Vaultstream_Settings::secret() );
		$viewer   = false === $viewer ? self::viewer() : $viewer;
		$video_id = trim( (string) $atts['id'] );
		if ( '' === $video_id ) {
			return self::error( 'missing_id', __( 'Add a video id: [vaultstream id="VIDEO_ID"].', 'vaultstream' ) );
		}

		$options = array();
		if ( '' !== $atts['player'] ) {
			$options['player'] = preg_replace( '/[^0-9]/', '', $atts['player'] );
		}
		if ( '' !== $atts['ttl'] ) {
			$options['ttl'] = max( 30, min( 86400, (int) $atts['ttl'] ) );
		}
		if ( '' !== $atts['watermark'] ) {
			$options['watermark'] = in_array( strtolower( $atts['watermark'] ), array( '1', 'on', 'yes', 'true' ), true );
		}
		$host = (string) wp_parse_url( home_url(), PHP_URL_HOST );

		try {
			$minted = $api->otp( $video_id, $api->otp_body( $options, $viewer, $host ) );
		} catch ( Vaultstream_Api_Error $error ) {
			return self::error( $error->error_code, $error->getMessage() );
		}

		$query = array(
			'otp'          => $minted['otp'],
			'playbackInfo' => $minted['playbackInfo'],
		);
		if ( ! empty( $options['player'] ) ) {
			$query['player'] = $options['player'];
		}
		if ( in_array( strtolower( $atts['autoplay'] ), array( '1', 'on', 'yes', 'true' ), true ) ) {
			$query['autoplay'] = '1';
		}
		if ( preg_match( '/^#?[0-9a-fA-F]{6}$/', $atts['primarycolor'] ) ) {
			$query['primaryColor'] = '#' . ltrim( $atts['primarycolor'], '#' );
		}
		$src = rtrim( (string) $settings['player_url'], '/' ) . '/v1/?' . http_build_query( $query, '', '&', PHP_QUERY_RFC3986 );

		$ratio = self::ratio( $atts['ratio'] );
		$title = '' !== $atts['title'] ? $atts['title'] : __( 'Video player', 'vaultstream' );
		$class = 'vaultstream-embed' . ( '' !== $atts['class'] ? ' ' . sanitize_html_class( $atts['class'] ) : '' );

		return sprintf(
			'<div class="%1$s" style="position:relative;width:100%%;padding-top:%2$s%%"><iframe src="%3$s" title="%4$s" style="position:absolute;inset:0;width:100%%;height:100%%;border:0" allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" loading="lazy"></iframe></div>',
			esc_attr( $class ),
			esc_attr( (string) $ratio ),
			esc_url( $src ),
			esc_attr( $title )
		);
	}

	/** "16:9" -> 56.25 (padding-top percent); anything odd falls back to 16:9. */
	public static function ratio( string $value ): float {
		if ( preg_match( '/^(\d{1,3}):(\d{1,3})$/', trim( $value ), $m ) && (int) $m[1] > 0 && (int) $m[2] > 0 ) {
			return round( (int) $m[2] / (int) $m[1] * 100, 4 );
		}
		return 56.25;
	}

	/** Editors see why a video can't play; visitors see a neutral message. */
	private static function error( string $code, string $message ): string {
		$text = current_user_can( 'edit_posts' )
			/* translators: 1: error message, 2: error code. */
			? sprintf( __( 'Video unavailable: %1$s (%2$s)', 'vaultstream' ), $message, $code )
			: __( 'This video can\'t be played right now.', 'vaultstream' );
		return '<div class="vaultstream-embed vaultstream-error" role="alert">' . esc_html( $text ) . '</div>';
	}
}

<?php
/**
 * Minimal WordPress stand-ins so the plugin's classes run under plain PHPUnit, without a
 * WordPress install. Only what the tested code calls is stubbed.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

require_once dirname( __DIR__ ) . '/vendor/autoload.php';

define( 'ABSPATH', __DIR__ . '/' );
define( 'VAULTSTREAM_VERSION', '0.1.0' );
define( 'VAULTSTREAM_FILE', dirname( __DIR__ ) . '/vaultstream.php' );
define( 'VAULTSTREAM_DIR', dirname( __DIR__ ) );
define( 'VAULTSTREAM_BRAND', 'Vaultstream' );
define( 'VAULTSTREAM_DOMAIN', 'vaultstream.dev' );

/** Test state the stubs read. */
final class WP_Stub_State {
	/** @var array<string, mixed> */
	public static array $options = array();
	public static ?WP_User $user = null;
	public static bool $can_edit = false;

	public static function reset(): void {
		self::$options  = array();
		self::$user     = null;
		self::$can_edit = false;
	}
}

final class WP_User {
	public function __construct(
		public int $ID = 0,
		public string $display_name = '',
		public string $user_email = ''
	) {}

	public function exists(): bool {
		return $this->ID > 0;
	}
}

final class WP_Error {
	public function __construct( public string $code = '', public string $message = '' ) {}
}

function __( string $text, string $domain = 'default' ): string {
	return $text;
}

function esc_html__( string $text, string $domain = 'default' ): string {
	return esc_html( $text );
}

function esc_html( string $text ): string {
	return htmlspecialchars( $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' );
}

function esc_attr( string $text ): string {
	return htmlspecialchars( $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' );
}

function esc_url( string $url ): string {
	if ( ! preg_match( '#^https?://#i', $url ) ) {
		return '';
	}
	return str_replace( array( '&', "'", '"', '<', '>' ), array( '&#038;', '&#039;', '&quot;', '', '' ), $url );
}

/** @param array<int, string>|null $protocols */
function esc_url_raw( string $url, ?array $protocols = null ): string {
	return preg_match( '#^https?://#i', $url ) ? $url : '';
}

function sanitize_text_field( string $text ): string {
	return trim( preg_replace( '/[\r\n\t ]+/', ' ', strip_tags( $text ) ) ?? '' );
}

function sanitize_html_class( string $class ): string {
	return preg_replace( '/[^A-Za-z0-9_-]/', '', $class ) ?? '';
}

function untrailingslashit( string $value ): string {
	return rtrim( $value, '/\\' );
}

/** @return mixed */
function wp_parse_url( string $url, int $component = -1 ) {
	return parse_url( $url, $component );
}

/** @param mixed $data */
function wp_json_encode( $data ): string {
	return (string) json_encode( $data );
}

/** @param mixed $thing */
function is_wp_error( $thing ): bool {
	return $thing instanceof WP_Error;
}

/** @param array<string, mixed> $response */
function wp_remote_retrieve_response_code( $response ): int {
	return (int) ( $response['response']['code'] ?? 0 );
}

/** @param array<string, mixed> $response */
function wp_remote_retrieve_body( $response ): string {
	return (string) ( $response['body'] ?? '' );
}

/**
 * @param mixed $default
 * @return mixed
 */
function get_option( string $name, $default = false ) {
	return WP_Stub_State::$options[ $name ] ?? $default;
}

/** @param mixed $value */
function update_option( string $name, $value, ?bool $autoload = null ): bool {
	WP_Stub_State::$options[ $name ] = $value;
	return true;
}

function delete_option( string $name ): bool {
	unset( WP_Stub_State::$options[ $name ] );
	return true;
}

function wp_get_current_user(): WP_User {
	return WP_Stub_State::$user ?? new WP_User();
}

function current_user_can( string $capability ): bool {
	return WP_Stub_State::$can_edit;
}

function home_url(): string {
	return 'https://school.example';
}

/**
 * @param array<string, string> $pairs
 * @param array<string, mixed>  $atts
 * @return array<string, string>
 */
function shortcode_atts( array $pairs, array $atts, string $shortcode = '' ): array {
	$out = array();
	foreach ( $pairs as $name => $default ) {
		$out[ $name ] = array_key_exists( $name, $atts ) ? (string) $atts[ $name ] : $default;
	}
	return $out;
}

require_once dirname( __DIR__ ) . '/includes/class-vaultstream-settings.php';
require_once dirname( __DIR__ ) . '/includes/class-vaultstream-api.php';
require_once dirname( __DIR__ ) . '/includes/class-vaultstream-embed.php';

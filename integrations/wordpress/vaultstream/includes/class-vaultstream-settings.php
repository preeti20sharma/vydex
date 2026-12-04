<?php
/**
 * Plugin settings: stored with autoload off, the API secret in its own option, never printed.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Reads and saves the settings, and renders the Settings > Vaultstream page.
 */
final class Vaultstream_Settings {

	public const OPTION        = 'vaultstream_settings';
	public const SECRET_OPTION = 'vaultstream_api_secret';
	public const PAGE          = 'vaultstream';
	public const NONCE         = 'vaultstream_save_settings';
	public const CAPABILITY    = 'manage_options';

	/**
	 * Defaults for every setting except the secret.
	 *
	 * @return array<string, mixed>
	 */
	public static function defaults(): array {
		return array(
			'mode'           => 'api',
			'api_url'        => 'https://api.' . VAULTSTREAM_DOMAIN,
			'player_url'     => 'https://player.' . VAULTSTREAM_DOMAIN,
			'server_url'     => '',
			'ttl'            => 300,
			'player'         => '',
			'restrict_site'  => true,
			'watermark'      => true,
			'watermark_text' => '{name} {email}',
		);
	}

	/**
	 * The saved settings merged over the defaults.
	 *
	 * @return array<string, mixed>
	 */
	public static function get(): array {
		$saved = get_option( self::OPTION, array() );
		return array_merge( self::defaults(), is_array( $saved ) ? $saved : array() );
	}

	/** The API secret (or, in server mode, the shared token for your endpoint). Never echo it. */
	public static function secret(): string {
		$secret = get_option( self::SECRET_OPTION, '' );
		return is_string( $secret ) ? $secret : '';
	}

	/**
	 * Clean user input into settings.
	 *
	 * @param array<string, mixed> $input Raw $_POST values (already unslashed).
	 * @return array<string, mixed>
	 */
	public static function sanitize( array $input ): array {
		$defaults = self::defaults();
		$mode     = isset( $input['mode'] ) && 'server' === $input['mode'] ? 'server' : 'api';
		$ttl      = isset( $input['ttl'] ) ? (int) $input['ttl'] : $defaults['ttl'];
		$player   = isset( $input['player'] ) ? preg_replace( '/[^0-9]/', '', (string) $input['player'] ) : '';
		$text     = isset( $input['watermark_text'] ) ? sanitize_text_field( (string) $input['watermark_text'] ) : '';

		return array(
			'mode'           => $mode,
			'api_url'        => self::url( $input['api_url'] ?? '', $defaults['api_url'] ),
			'player_url'     => self::url( $input['player_url'] ?? '', $defaults['player_url'] ),
			'server_url'     => self::url( $input['server_url'] ?? '', '' ),
			'ttl'            => max( 30, min( 86400, $ttl ) ),
			'player'         => (string) $player,
			'restrict_site'  => ! empty( $input['restrict_site'] ),
			'watermark'      => ! empty( $input['watermark'] ),
			'watermark_text' => '' !== $text ? mb_substr( $text, 0, 200 ) : $defaults['watermark_text'],
		);
	}

	/**
	 * An https URL (http only for localhost), without a trailing slash.
	 *
	 * @param mixed  $value    Input.
	 * @param string $fallback Used when the input is not a usable URL.
	 */
	private static function url( $value, string $fallback ): string {
		$url = esc_url_raw( trim( (string) $value ), array( 'https', 'http' ) );
		if ( '' === $url ) {
			return $fallback;
		}
		$scheme = (string) wp_parse_url( $url, PHP_URL_SCHEME );
		$host   = (string) wp_parse_url( $url, PHP_URL_HOST );
		if ( 'https' !== $scheme && ! in_array( $host, array( 'localhost', '127.0.0.1' ), true ) ) {
			return $fallback;
		}
		return untrailingslashit( $url );
	}

	/** Hooks for the admin page. */
	public static function register(): void {
		add_action( 'admin_menu', array( self::class, 'menu' ) );
		add_action( 'admin_post_' . self::NONCE, array( self::class, 'save' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( VAULTSTREAM_FILE ), array( self::class, 'action_links' ) );
	}

	/**
	 * A "Settings" link on the Plugins screen.
	 *
	 * @param array<int|string, string> $links Existing links.
	 * @return array<int|string, string>
	 */
	public static function action_links( array $links ): array {
		$url = admin_url( 'options-general.php?page=' . self::PAGE );
		array_unshift( $links, '<a href="' . esc_url( $url ) . '">' . esc_html__( 'Settings', 'vaultstream' ) . '</a>' );
		return $links;
	}

	public static function menu(): void {
		add_options_page(
			/* translators: %s: product name. */
			sprintf( __( '%s video', 'vaultstream' ), VAULTSTREAM_BRAND ),
			VAULTSTREAM_BRAND,
			self::CAPABILITY,
			self::PAGE,
			array( self::class, 'render' )
		);
	}

	/** Save handler for admin-post.php: capability and nonce first. */
	public static function save(): void {
		if ( ! current_user_can( self::CAPABILITY ) ) {
			wp_die( esc_html__( 'You are not allowed to change these settings.', 'vaultstream' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( self::NONCE );

		$raw = isset( $_POST['vaultstream'] ) && is_array( $_POST['vaultstream'] )
			? wp_unslash( $_POST['vaultstream'] ) // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- sanitized below.
			: array();
		$settings = self::sanitize( $raw );
		// autoload=false: the settings and the secret are read only when a video renders.
		update_option( self::OPTION, $settings, false );

		$secret = isset( $raw['api_secret'] ) ? trim( (string) $raw['api_secret'] ) : '';
		if ( ! empty( $raw['clear_secret'] ) ) {
			delete_option( self::SECRET_OPTION );
		} elseif ( '' !== $secret ) {
			// An empty field keeps the saved secret: it is never sent back to the browser.
			update_option( self::SECRET_OPTION, sanitize_text_field( $secret ), false );
		}

		wp_safe_redirect( add_query_arg( 'updated', '1', admin_url( 'options-general.php?page=' . self::PAGE ) ) );
		exit;
	}

	/** The settings page. */
	public static function render(): void {
		if ( ! current_user_can( self::CAPABILITY ) ) {
			return;
		}
		$s          = self::get();
		$has_secret = '' !== self::secret();
		$field      = static fn( string $name ): string => 'vaultstream[' . $name . ']';
		?>
		<div class="wrap">
			<h1><?php echo esc_html( sprintf( /* translators: %s: product name. */ __( '%s video', 'vaultstream' ), VAULTSTREAM_BRAND ) ); ?></h1>
			<?php if ( isset( $_GET['updated'] ) ) : // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- display only. ?>
				<div class="notice notice-success is-dismissible"><p><?php esc_html_e( 'Settings saved.', 'vaultstream' ); ?></p></div>
			<?php endif; ?>
			<p>
				<?php
				echo esc_html(
					sprintf(
						/* translators: %s: product name. */
						__( 'Embed a video with [vaultstream id="VIDEO_ID"] or the "%s video" block. Every page view gets a fresh one-time playback token (OTP).', 'vaultstream' ),
						VAULTSTREAM_BRAND
					)
				);
				?>
			</p>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="<?php echo esc_attr( self::NONCE ); ?>" />
				<?php wp_nonce_field( self::NONCE ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><?php esc_html_e( 'Get OTPs from', 'vaultstream' ); ?></th>
						<td>
							<fieldset>
								<label><input type="radio" name="<?php echo esc_attr( $field( 'mode' ) ); ?>" value="api" <?php checked( 'api', $s['mode'] ); ?> />
									<?php esc_html_e( 'The API directly, with an API secret (OTP creator level) stored here', 'vaultstream' ); ?></label><br />
								<label><input type="radio" name="<?php echo esc_attr( $field( 'mode' ) ); ?>" value="server" <?php checked( 'server', $s['mode'] ); ?> />
									<?php esc_html_e( 'My own server endpoint, which keeps the API secret', 'vaultstream' ); ?></label>
							</fieldset>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="vaultstream-secret"><?php esc_html_e( 'API secret', 'vaultstream' ); ?></label></th>
						<td>
							<input id="vaultstream-secret" type="password" class="regular-text" autocomplete="new-password"
								name="<?php echo esc_attr( $field( 'api_secret' ) ); ?>" value=""
								placeholder="<?php echo esc_attr( $has_secret ? __( 'Saved. Leave empty to keep it.', 'vaultstream' ) : '' ); ?>" />
							<?php if ( $has_secret ) : ?>
								<label><input type="checkbox" name="<?php echo esc_attr( $field( 'clear_secret' ) ); ?>" value="1" /> <?php esc_html_e( 'Remove the saved secret', 'vaultstream' ); ?></label>
							<?php endif; ?>
							<p class="description"><?php esc_html_e( 'API mode: an API key at the OTP creator level, from Developers in the dashboard. Server mode: an optional token sent to your endpoint as Authorization: Bearer. It is stored with autoload off and never shown again.', 'vaultstream' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="vaultstream-server"><?php esc_html_e( 'Your OTP endpoint', 'vaultstream' ); ?></label></th>
						<td>
							<input id="vaultstream-server" type="url" class="regular-text" name="<?php echo esc_attr( $field( 'server_url' ) ); ?>" value="<?php echo esc_attr( (string) $s['server_url'] ); ?>" />
							<p class="description"><?php esc_html_e( 'Server mode only. Receives the OTP request body as JSON plus videoId, and must answer {"otp": "...", "playbackInfo": "..."}.', 'vaultstream' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="vaultstream-api"><?php esc_html_e( 'API URL', 'vaultstream' ); ?></label></th>
						<td><input id="vaultstream-api" type="url" class="regular-text" name="<?php echo esc_attr( $field( 'api_url' ) ); ?>" value="<?php echo esc_attr( (string) $s['api_url'] ); ?>" /></td>
					</tr>
					<tr>
						<th scope="row"><label for="vaultstream-player-url"><?php esc_html_e( 'Player URL', 'vaultstream' ); ?></label></th>
						<td><input id="vaultstream-player-url" type="url" class="regular-text" name="<?php echo esc_attr( $field( 'player_url' ) ); ?>" value="<?php echo esc_attr( (string) $s['player_url'] ); ?>" /></td>
					</tr>
					<tr>
						<th scope="row"><label for="vaultstream-profile"><?php esc_html_e( 'Default player profile', 'vaultstream' ); ?></label></th>
						<td>
							<input id="vaultstream-profile" type="text" inputmode="numeric" class="small-text" name="<?php echo esc_attr( $field( 'player' ) ); ?>" value="<?php echo esc_attr( (string) $s['player'] ); ?>" />
							<p class="description"><?php esc_html_e( 'A profile id from Player studio. Empty uses the account default.', 'vaultstream' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="vaultstream-ttl"><?php esc_html_e( 'OTP lifetime (seconds)', 'vaultstream' ); ?></label></th>
						<td><input id="vaultstream-ttl" type="number" min="30" max="86400" class="small-text" name="<?php echo esc_attr( $field( 'ttl' ) ); ?>" value="<?php echo esc_attr( (string) $s['ttl'] ); ?>" /></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Security', 'vaultstream' ); ?></th>
						<td>
							<label><input type="checkbox" name="<?php echo esc_attr( $field( 'restrict_site' ) ); ?>" value="1" <?php checked( (bool) $s['restrict_site'] ); ?> />
								<?php esc_html_e( 'Play only on this site (adds this domain to each OTP\'s whitelist)', 'vaultstream' ); ?></label>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Watermark', 'vaultstream' ); ?></th>
						<td>
							<label><input type="checkbox" name="<?php echo esc_attr( $field( 'watermark' ) ); ?>" value="1" <?php checked( (bool) $s['watermark'] ); ?> />
								<?php esc_html_e( 'Show the signed-in viewer\'s details as a moving watermark', 'vaultstream' ); ?></label>
							<p><input type="text" class="regular-text" name="<?php echo esc_attr( $field( 'watermark_text' ) ); ?>" value="<?php echo esc_attr( (string) $s['watermark_text'] ); ?>" /></p>
							<p class="description"><?php esc_html_e( 'Variables: {name}, {email}, {userId}, {ip}, {date}. The plugin passes the WordPress user\'s display name, email and ID.', 'vaultstream' ); ?></p>
						</td>
					</tr>
				</table>
				<?php submit_button(); ?>
			</form>
		</div>
		<?php
	}
}

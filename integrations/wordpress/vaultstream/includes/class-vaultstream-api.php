<?php
/**
 * Gets a playback OTP for one page view: from the API with the stored secret, or from the
 * site owner's own server endpoint. OTPs are never cached (no transients): each is bound to the
 * first viewer who plays it.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * A refusal or failure, with a stable code and a message safe to show an editor.
 */
final class Vaultstream_Api_Error extends RuntimeException {

	public function __construct( public readonly string $error_code, string $message ) {
		parent::__construct( $message );
	}
}

/**
 * The OTP client.
 */
final class Vaultstream_Api {

	public const TIMEOUT = 10;

	/** @var callable(string, array<string, mixed>): mixed */
	private $transport;

	/**
	 * @param array<string, mixed> $settings  From Vaultstream_Settings::get().
	 * @param string               $secret    API secret (api mode) or endpoint token (server mode).
	 * @param callable|null        $transport Defaults to wp_remote_post; tests pass a fake.
	 */
	public function __construct(
		private readonly array $settings,
		private readonly string $secret,
		?callable $transport = null
	) {
		$this->transport = $transport ?? 'wp_remote_post';
	}

	/**
	 * The OTP request body: watermark with the viewer's details, the site restriction, the
	 * player profile and the TTL. Field names follow the public OTP API.
	 *
	 * @param array<string, mixed> $options Shortcode options: player, ttl, watermark (bool).
	 * @param array{id: string, name: string, email: string}|null $viewer The signed-in user.
	 * @return array<string, mixed>
	 */
	public function otp_body( array $options, ?array $viewer, string $site_host ): array {
		$body = array( 'ttl' => (int) ( $options['ttl'] ?? $this->settings['ttl'] ) );

		$player = (string) ( $options['player'] ?? $this->settings['player'] );
		if ( '' !== $player ) {
			$body['player'] = $player;
		}
		if ( ! empty( $this->settings['restrict_site'] ) && '' !== $site_host ) {
			$body['whitelisthref'] = $site_host;
		}

		$watermark = array_key_exists( 'watermark', $options )
			? (bool) $options['watermark']
			: (bool) $this->settings['watermark'];
		if ( null !== $viewer ) {
			// The viewer's details are watermark variables ({name}, {email}, {userId}), cut to the
			// API's field limits.
			$body['userId'] = mb_substr( $viewer['id'], 0, 128 );
			$body['name']   = mb_substr( $viewer['name'], 0, 100 );
			$body['email']  = mb_substr( $viewer['email'], 0, 254 );
		}
		if ( $watermark && null !== $viewer ) {
			$body['annotate'] = array(
				array(
					'type'     => 'rtext',
					'text'     => (string) $this->settings['watermark_text'],
					'alpha'    => '0.6',
					'color'    => '0xFFFFFF',
					'size'     => '15',
					'interval' => '5000',
				),
			);
		}
		return $body;
	}

	/**
	 * Mint an OTP for a video.
	 *
	 * @param array<string, mixed> $body From otp_body().
	 * @return array{otp: string, playbackInfo: string}
	 * @throws Vaultstream_Api_Error When it can't.
	 */
	public function otp( string $video_id, array $body ): array {
		if ( ! preg_match( '/^[A-Za-z0-9_-]{1,64}$/', $video_id ) ) {
			throw new Vaultstream_Api_Error( 'invalid_video_id', __( 'The video id is not valid.', 'vaultstream' ) );
		}
		$headers = array(
			'Content-Type' => 'application/json',
			'Accept'       => 'application/json',
		);
		if ( 'server' === $this->settings['mode'] ) {
			$url = (string) $this->settings['server_url'];
			if ( '' === $url ) {
				throw new Vaultstream_Api_Error( 'not_configured', __( 'Set your OTP endpoint in Settings.', 'vaultstream' ) );
			}
			$body['videoId'] = $video_id;
			if ( '' !== $this->secret ) {
				$headers['Authorization'] = 'Bearer ' . $this->secret;
			}
		} else {
			if ( '' === $this->secret ) {
				throw new Vaultstream_Api_Error( 'not_configured', __( 'Add an API secret in Settings.', 'vaultstream' ) );
			}
			$url                      = rtrim( (string) $this->settings['api_url'], '/' ) . '/v1/videos/' . rawurlencode( $video_id ) . '/otp';
			$headers['Authorization'] = 'Apisecret ' . $this->secret;
		}

		$response = ( $this->transport )(
			$url,
			array(
				'method'      => 'POST',
				'timeout'     => self::TIMEOUT,
				'redirection' => 0,
				'headers'     => $headers,
				'body'        => wp_json_encode( $body ),
			)
		);
		if ( is_wp_error( $response ) ) {
			throw new Vaultstream_Api_Error( 'network', __( 'Could not reach the video service.', 'vaultstream' ) );
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		$data   = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		if ( $status < 200 || $status >= 300 || ! is_array( $data ) ) {
			$code    = is_array( $data ) && isset( $data['code'] ) ? (string) $data['code'] : 'http_' . $status;
			$message = is_array( $data ) && isset( $data['message'] ) ? (string) $data['message'] : __( 'The video service refused the request.', 'vaultstream' );
			throw new Vaultstream_Api_Error( $code, $message );
		}
		if ( empty( $data['otp'] ) || empty( $data['playbackInfo'] ) || ! is_string( $data['otp'] ) || ! is_string( $data['playbackInfo'] ) ) {
			throw new Vaultstream_Api_Error( 'bad_response', __( 'The OTP response was incomplete.', 'vaultstream' ) );
		}
		return array(
			'otp'          => $data['otp'],
			'playbackInfo' => $data['playbackInfo'],
		);
	}
}

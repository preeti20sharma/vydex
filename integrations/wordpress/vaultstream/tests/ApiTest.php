<?php
/**
 * The OTP request: body, headers, modes and error handling.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

use PHPUnit\Framework\TestCase;

final class ApiTest extends TestCase {

	/** @var array<int, array{url: string, args: array<string, mixed>}> */
	private array $calls = array();

	protected function setUp(): void {
		WP_Stub_State::reset();
		$this->calls = array();
	}

	/**
	 * A transport that records the request and answers with $status and $body.
	 *
	 * @param mixed $body Decoded JSON to answer with.
	 */
	private function transport( int $status = 200, $body = array( 'otp' => 'o-1', 'playbackInfo' => 'pi-1' ) ): callable {
		return function ( string $url, array $args ) use ( $status, $body ) {
			$this->calls[] = array(
				'url'  => $url,
				'args' => $args,
			);
			return array(
				'response' => array( 'code' => $status ),
				'body'     => json_encode( $body ),
			);
		};
	}

	/** @param array<string, mixed> $overrides */
	private function settings( array $overrides = array() ): array {
		return array_merge( Vaultstream_Settings::defaults(), $overrides );
	}

	public function test_body_carries_viewer_watermark_and_site(): void {
		$api  = new Vaultstream_Api( $this->settings(), 'secret', $this->transport() );
		$body = $api->otp_body(
			array(),
			array(
				'id'    => '7',
				'name'  => 'Ada',
				'email' => 'ada@example.com',
			),
			'school.example'
		);

		$this->assertSame( 300, $body['ttl'] );
		$this->assertSame( 'school.example', $body['whitelisthref'] );
		$this->assertSame( '7', $body['userId'] );
		$this->assertSame( 'Ada', $body['name'] );
		$this->assertSame( 'ada@example.com', $body['email'] );
		$this->assertSame( 'rtext', $body['annotate'][0]['type'] );
		$this->assertSame( '{name} {email}', $body['annotate'][0]['text'] );
	}

	public function test_visitors_and_watermark_off_send_no_annotation(): void {
		$api = new Vaultstream_Api( $this->settings( array( 'restrict_site' => false ) ), 'secret', $this->transport() );

		$visitor = $api->otp_body( array(), null, 'school.example' );
		$this->assertArrayNotHasKey( 'annotate', $visitor );
		$this->assertArrayNotHasKey( 'userId', $visitor );
		$this->assertArrayNotHasKey( 'whitelisthref', $visitor );

		$off = $api->otp_body(
			array(
				'watermark' => false,
				'ttl'       => 120,
				'player'    => '3',
			),
			array(
				'id'    => '7',
				'name'  => 'Ada',
				'email' => 'ada@example.com',
			),
			'school.example'
		);
		$this->assertArrayNotHasKey( 'annotate', $off );
		$this->assertSame( 120, $off['ttl'] );
		$this->assertSame( '3', $off['player'] );
	}

	public function test_api_mode_posts_with_the_secret(): void {
		$api    = new Vaultstream_Api( $this->settings(), 'sk_live_1', $this->transport() );
		$minted = $api->otp( 'vid_abc', array( 'ttl' => 300 ) );

		$this->assertSame(
			array(
				'otp'          => 'o-1',
				'playbackInfo' => 'pi-1',
			),
			$minted
		);
		$this->assertCount( 1, $this->calls );
		$this->assertSame( 'https://api.vaultstream.dev/v1/videos/vid_abc/otp', $this->calls[0]['url'] );
		$this->assertSame( 'Apisecret sk_live_1', $this->calls[0]['args']['headers']['Authorization'] );
		$this->assertSame( 0, $this->calls[0]['args']['redirection'] );
		$this->assertSame( array( 'ttl' => 300 ), json_decode( $this->calls[0]['args']['body'], true ) );
	}

	public function test_server_mode_posts_to_the_site_owners_endpoint(): void {
		$settings = $this->settings(
			array(
				'mode'       => 'server',
				'server_url' => 'https://school.example/otp',
			)
		);
		$api      = new Vaultstream_Api( $settings, 'shared-token', $this->transport() );
		$api->otp( 'vid_abc', array( 'ttl' => 300 ) );

		$this->assertSame( 'https://school.example/otp', $this->calls[0]['url'] );
		$this->assertSame( 'Bearer shared-token', $this->calls[0]['args']['headers']['Authorization'] );
		$this->assertSame( 'vid_abc', json_decode( $this->calls[0]['args']['body'], true )['videoId'] );
	}

	public function test_invalid_id_is_refused_before_any_request(): void {
		$api = new Vaultstream_Api( $this->settings(), 'secret', $this->transport() );
		try {
			$api->otp( '../../admin', array() );
			$this->fail( 'Expected an error.' );
		} catch ( Vaultstream_Api_Error $error ) {
			$this->assertSame( 'invalid_video_id', $error->error_code );
		}
		$this->assertCount( 0, $this->calls );
	}

	public function test_missing_secret_and_api_errors(): void {
		$api = new Vaultstream_Api( $this->settings(), '', $this->transport() );
		try {
			$api->otp( 'vid_abc', array() );
			$this->fail( 'Expected an error.' );
		} catch ( Vaultstream_Api_Error $error ) {
			$this->assertSame( 'not_configured', $error->error_code );
		}

		$refused = new Vaultstream_Api(
			$this->settings(),
			'secret',
			$this->transport(
				404,
				array(
					'code'    => 'not_found',
					'message' => 'No such video.',
				)
			)
		);
		try {
			$refused->otp( 'vid_abc', array() );
			$this->fail( 'Expected an error.' );
		} catch ( Vaultstream_Api_Error $error ) {
			$this->assertSame( 'not_found', $error->error_code );
			$this->assertSame( 'No such video.', $error->getMessage() );
		}
	}
}

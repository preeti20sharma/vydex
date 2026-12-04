<?php
/**
 * The shared render callback: iframe output, escaping, and that the secret never leaks.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

use PHPUnit\Framework\TestCase;

final class EmbedTest extends TestCase {

	private const SECRET = 'sk_live_do_not_print';

	protected function setUp(): void {
		WP_Stub_State::reset();
		WP_Stub_State::$options[ Vaultstream_Settings::SECRET_OPTION ] = self::SECRET;
	}

	/** @param mixed $body */
	private function api( int $status = 200, $body = null ): Vaultstream_Api {
		$body ??= array(
			'otp'          => 'otp"<x>',
			'playbackInfo' => 'pi&1',
		);
		return new Vaultstream_Api(
			Vaultstream_Settings::get(),
			Vaultstream_Settings::secret(),
			static fn(): array => array(
				'response' => array( 'code' => $status ),
				'body'     => json_encode( $body ),
			)
		);
	}

	/** @param array<string, string> $atts */
	private function atts( array $atts ): array {
		return array_merge( Vaultstream_Embed::defaults(), $atts );
	}

	public function test_renders_an_escaped_iframe(): void {
		$html = Vaultstream_Embed::render(
			$this->atts(
				array(
					'id'    => 'vid_abc',
					'title' => 'Lesson "1" <script>',
					'ratio' => '4:3',
				)
			),
			$this->api(),
			null
		);

		$this->assertStringContainsString( '<iframe src="https://player.vaultstream.dev/v1/?otp=', $html );
		$this->assertStringContainsString( 'otp=otp%22%3Cx%3E', $html );
		$this->assertStringContainsString( 'playbackInfo=pi%261', $html );
		$this->assertStringContainsString( 'title="Lesson &quot;1&quot; &lt;script&gt;"', $html );
		$this->assertStringContainsString( 'padding-top:75%', $html );
		$this->assertStringContainsString( 'allow="encrypted-media; autoplay; fullscreen; picture-in-picture"', $html );
		$this->assertStringNotContainsString( '<script>', $html );
		$this->assertStringNotContainsString( self::SECRET, $html );
		$this->assertTrue( defined( 'DONOTCACHEPAGE' ) );
	}

	public function test_block_uses_the_same_callback(): void {
		$html = Vaultstream_Embed::render(
			array_merge(
				Vaultstream_Embed::defaults(),
				array(
					'id'     => 'vid_abc',
					'player' => '3',
				)
			),
			$this->api(),
			null
		);
		$this->assertStringContainsString( 'player=3', $html );

		// block() maps attribute names onto the shortcode's; an empty id renders the error box.
		$empty = Vaultstream_Embed::block( array( 'videoId' => '' ) );
		$this->assertStringContainsString( 'vaultstream-error', $empty );
	}

	public function test_errors_are_neutral_for_visitors_and_detailed_for_editors(): void {
		$atts = $this->atts( array( 'id' => 'vid_abc' ) );
		$api  = $this->api(
			403,
			array(
				'code'    => 'insufficient_scope',
				'message' => 'The key <b>cannot</b> mint OTPs.',
			)
		);

		$visitor = Vaultstream_Embed::render( $atts, $api, null );
		$this->assertStringContainsString( 'can&#039;t be played right now', $visitor );
		$this->assertStringNotContainsString( 'insufficient_scope', $visitor );

		WP_Stub_State::$can_edit = true;
		$editor                  = Vaultstream_Embed::render( $atts, $api, null );
		$this->assertStringContainsString( 'insufficient_scope', $editor );
		$this->assertStringContainsString( '&lt;b&gt;cannot&lt;/b&gt;', $editor );
		$this->assertStringNotContainsString( self::SECRET, $editor );
	}

	public function test_invalid_id_never_reaches_the_api(): void {
		WP_Stub_State::$can_edit = true;
		$called                  = false;
		$api                     = new Vaultstream_Api(
			Vaultstream_Settings::get(),
			self::SECRET,
			static function () use ( &$called ): array {
				$called = true;
				return array();
			}
		);
		$html = Vaultstream_Embed::render( $this->atts( array( 'id' => '"><script>alert(1)</script>' ) ), $api, null );

		$this->assertFalse( $called );
		$this->assertStringContainsString( 'invalid_video_id', $html );
		$this->assertStringNotContainsString( '<script>', $html );
	}

	public function test_ratio_parsing(): void {
		$this->assertSame( 56.25, Vaultstream_Embed::ratio( '16:9' ) );
		$this->assertSame( 177.7778, Vaultstream_Embed::ratio( '9:16' ) );
		$this->assertSame( 56.25, Vaultstream_Embed::ratio( '0:9' ) );
		$this->assertSame( 56.25, Vaultstream_Embed::ratio( 'wide' ) );
	}

	public function test_settings_sanitize_and_never_store_the_secret_in_settings(): void {
		$clean = Vaultstream_Settings::sanitize(
			array(
				'mode'       => 'server',
				'server_url' => 'http://evil.example/otp',
				'ttl'        => '5',
				'player'     => '3a',
				'api_secret' => 'sk_x',
			)
		);
		$this->assertSame( 'server', $clean['mode'] );
		$this->assertSame( '', $clean['server_url'] );
		$this->assertSame( 30, $clean['ttl'] );
		$this->assertSame( '3', $clean['player'] );
		$this->assertArrayNotHasKey( 'api_secret', $clean );
	}
}

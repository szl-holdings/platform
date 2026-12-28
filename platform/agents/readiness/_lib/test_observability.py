"""Offline actual-executor regressions for positive counter sample evidence."""
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

PATH = Path(__file__).resolve().parent.parent / 'readiness-observability' / 'executor.py'
SPEC = importlib.util.spec_from_file_location('readiness_observability_under_test', PATH)
observability = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(observability)


class CounterSamplesTest(unittest.TestCase):
    def observe(self, body, status=200):
        with patch.object(observability, 'OTEL_COLLECTOR_URL', None), \
                patch.object(observability, '_get', side_effect=[(200, ''), (status, body)]):
            return observability.check_flagship('https://fixture.invalid')

    def test_comments_do_not_prove_counters(self):
        body = '\n'.join(f'# HELP {name} synthetic counter\n# TYPE {name} counter'
                         for name in observability.REQUIRED_COUNTERS) + '\n'
        self.assertFalse(any(self.observe(body)['required_counters'].values()))

    def test_lookalike_sample_names_do_not_prove_counters(self):
        for prefix, suffix in [('other_', ''), ('', '_bucket'), ('', '_shadow')]:
            with self.subTest(prefix=prefix, suffix=suffix):
                body = ''.join(f'{prefix}{name}{suffix} 1\n' for name in observability.REQUIRED_COUNTERS)
                self.assertFalse(any(self.observe(body)['required_counters'].values()))

    def test_label_values_and_arbitrary_text_do_not_prove_counters(self):
        for template in ['other{{description="{name}"}} 1\n', 'message: {name}\n',
                         '<p>{name}</p>\n']:
            with self.subTest(template=template):
                body = ''.join(template.format(name=name) for name in observability.REQUIRED_COUNTERS)
                self.assertFalse(any(self.observe(body)['required_counters'].values()))

    def test_complete_plain_and_labelled_samples_are_observed(self):
        for template in ['{name} 0\n', '  {name}{{}}\t2.5e1 1700000000000\t\n',
                         '{name}{{code="ok",route="a,b}}",}} +4\n',
                         '{{"{name}","route.name"="a,b",}} 1\n']:
            with self.subTest(template=template):
                body = ''.join(template.format(name=name) for name in observability.REQUIRED_COUNTERS)
                self.assertTrue(all(self.observe(body)['required_counters'].values()))

    def test_malformed_or_unusable_values_provide_no_positive_evidence(self):
        for value in ['', 'not_a_number', 'NaN', '+Inf', '-Inf', '1e999', '-1',
                      '1 extra', '1 9223372036854775808']:
            with self.subTest(value=value):
                body = ''.join(f'{name} {value}\n' for name in observability.REQUIRED_COUNTERS)
                self.assertFalse(any(self.observe(body)['required_counters'].values()))

    def test_malformed_labels_provide_no_positive_evidence(self):
        for labels in ['{x=no_quotes}', '{x="one",x="two"}', '{x="one",,,}',
                       '{__name__="other"}', '{x="bad\\q"}']:
            with self.subTest(labels=labels):
                body = ''.join(f'{name}{labels} 1\n' for name in observability.REQUIRED_COUNTERS)
                self.assertFalse(any(self.observe(body)['required_counters'].values()))

    def test_unterminated_final_line_does_not_prove_counter(self):
        name = observability.REQUIRED_COUNTERS[0]
        self.assertFalse(self.observe(f'{name} 1')['required_counters'][name])
        self.assertTrue(self.observe(f'{name} 1\n')['required_counters'][name])

    def test_only_lf_separates_metric_samples(self):
        for separator in ['\r', '\v', '\f', '\x85', '\u2028', '\u2029']:
            with self.subTest(separator=repr(separator)):
                body = ''.join(f'prose{separator}{name} 1\n'
                               for name in observability.REQUIRED_COUNTERS)
                self.assertFalse(any(self.observe(body)['required_counters'].values()))

    def test_unicode_separators_inside_label_values_are_preserved(self):
        for separator in ['\u2028', '\u2029']:
            with self.subTest(separator=repr(separator)):
                body = ''.join(f'{name}{{label="alpha{separator}beta"}} 1\n'
                               for name in observability.REQUIRED_COUNTERS)
                self.assertTrue(all(self.observe(body)['required_counters'].values()))

    def test_extremely_long_timestamp_does_not_abort_probe(self):
        name = observability.REQUIRED_COUNTERS[0]
        result = self.observe(f'{name} 1 {"9" * 5000}\n')
        self.assertFalse(result['required_counters'][name])

    def test_duplicate_quoted_and_unquoted_label_names_are_rejected(self):
        name = observability.REQUIRED_COUNTERS[0]
        self.assertFalse(self.observe(f'{name}{{x="one","x"="two"}} 1\n')['required_counters'][name])

    def test_escaped_label_values_are_accepted(self):
        name = observability.REQUIRED_COUNTERS[0]
        body = name + r'{path="a\\b",line="a\nb",quote="a\"b"} 1' + '\n'
        self.assertTrue(self.observe(body)['required_counters'][name])

    def test_non_success_metrics_response_does_not_prove_counters(self):
        body = ''.join(f'{name} 1\n' for name in observability.REQUIRED_COUNTERS)
        for status in (0, 404, 500):
            with self.subTest(status=status):
                self.assertFalse(any(self.observe(body, status)['required_counters'].values()))

    def test_valid_samples_do_not_invent_trace_continuity(self):
        body = ''.join(f'{name} 1\n' for name in observability.REQUIRED_COUNTERS)
        self.assertIsNone(self.observe(body)['wire_d_propagated'])


class TraceEvidenceTest(unittest.TestCase):
    trace = 'a' * 32
    parent = 'b' * 16
    child = 'c' * 16
    request = f'00-{trace}-{parent}-01'
    echo = f'00-{trace}-{child}-01'

    def probe(self, recent, status=200, service=None, health='', echoes=(), collector=200):
        def get(url, **kwargs):
            if url.endswith('/healthz'):
                if 'echo' in kwargs:
                    kwargs['echo'].extend(echoes)
                return status, health
            if url.endswith('/recent'):
                return collector, recent
            self.assertTrue(url.endswith('/metrics'))
            return 200, 'http_requests_total 1\n'

        with patch.object(observability, 'OTEL_COLLECTOR_URL', 'http://collector.invalid'), \
                patch.object(observability, '_traceparent', return_value=(self.trace, self.request)), \
                patch.object(observability, '_get', side_effect=get) as calls, \
                patch.object(observability.time, 'sleep'), \
                patch.object(observability.time, 'time_ns', return_value=1000):
            params = {} if service is None else {'service': service}
            row = observability.check_flagship('https://fixture.invalid', **params)
            self.assertTrue(row['required_counters']['http_requests_total'])
            self.assertEqual(row['request_status'], status)
            if status != 200:
                self.assertEqual(calls.call_count, 2)
            return row['wire_d_propagated']

    def test_trace_mention_is_insufficient(self):
        for text in (f'failed {self.trace}', f'{{"error":"{self.trace}"}}',
                     f'<html>{self.request}</html>', '{"broken":"' + self.trace):
            with self.subTest(text=text):
                self.assertFalse(self.probe(text))

    def test_unsuccessful_health_does_not_poll(self):
        self.assertFalse(self.probe(self.trace, status=503))

    def span(self, **changes):
        return dict(dict(traceId=self.trace, spanId=self.child, parentSpanId=self.parent,
                         name='GET /healthz', kind=2, startTimeUnixNano='1000',
                         endTimeUnixNano=1000), **changes)

    def payload(self, *spans, name='amaru'):
        attrs = [{'key': 'service.name', 'value': {'stringValue': name}}]
        return {'resourceSpans': [{'resource': {'attributes': attrs},
                                   'scopeSpans': [{'spans': list(spans)}]}]}

    def observed(self, payload, service='amaru', echoes=None, collector=200, **changes):
        health = dict(schema='szl.organ.healthz/v2', organ=service, status='ok',
                      trace_context=True, span_exported=True)
        health.update(changes)
        return self.probe(payload if isinstance(payload, str) else json.dumps(payload),
                          service=service, health=json.dumps(health), collector=collector,
                          echoes=[self.echo] if echoes is None else echoes)

    def test_matching_span_and_ack(self):
        for service in ('amaru', 'rosie', 'sentra', 'killinchu', 'a11oy'):
            with self.subTest(service=service):
                span = self.span()
                if service in ('a11oy', 'killinchu'):
                    span.update(name=f'{service} GET /healthz', attributes=[
                        {'key': 'http.method', 'value': {'stringValue': 'GET'}},
                        {'key': 'http.route', 'value': {'stringValue': '/healthz'}},
                        {'key': 'szl.service', 'value': {'stringValue': service}},
                        {'key': 'http.status_code', 'value': {'intValue': '200'}}])
                payload = self.payload(self.span(traceId='d' * 32), span, name=service)
                self.assertIs(self.observed(payload, service=service), True)

    def test_wrong_service_partial_or_ambiguous_evidence(self):
        valid = self.payload(self.span())
        conflicting = self.payload(self.span())
        conflicting['resourceSpans'][0]['resource']['attributes'].append(
            {'key': 'szl.organ', 'value': {'stringValue': 'rosie'}})
        for payload in (self.payload(self.span(), name='rosie'), self.payload(),
                        self.payload(self.span(), self.span()), conflicting,
                        {'error': True, **valid}, {'metadata': valid},
                        {'resourceSpans': [None]}, {'resourceSpans': {}},
                        {'resourceSpans': [*valid['resourceSpans'], {}]},
                        'not JSON ' + self.trace, json.dumps(valid)[:-1],
                        json.dumps(valid).replace('"kind":', '"kind": 1, "kind":'),
                        json.dumps(valid).replace('"kind":', '"other": NaN, "kind":')):
            with self.subTest(payload=str(payload)[:60]):
                self.assertIs(self.observed(payload), False)
        self.assertFalse(self.observed(valid, collector=503))
        self.assertFalse(self.probe(json.dumps(valid), service='a11oy', health='ok'))

    def test_unrelated_or_stale_span(self):
        for field, wrong in [('traceId', 'd' * 32), ('traceId', self.trace + 'f'),
                             ('parentSpanId', 'd' * 16), ('spanId', 'd' * 16),
                             ('spanId', '0' * 16), ('spanId', self.parent), ('kind', 1),
                             ('status', {'code': 2}), ('status', {'code': True}),
                             ('name', 'GET /'), ('startTimeUnixNano', 999),
                             ('startTimeUnixNano', True), ('endTimeUnixNano', '999'),
                             ('endTimeUnixNano', 1001)]:
            with self.subTest(field=field, value=wrong):
                self.assertFalse(self.observed(self.payload(self.span(**{field: wrong}))))

    def test_traced_health_ack_must_match(self):
        valid = self.payload(self.span())
        for changes in (dict(schema='v1'), dict(status='error'), dict(organ='rosie'),
                        dict(span_exported=False), dict(span_exported=1),
                        dict(trace_context=False), dict(echoes=[]), dict(echoes=[self.request]),
                        dict(echoes=[self.echo, self.echo]), dict(echoes=[self.echo[:-1] + '0']),
                        dict(echoes=[self.echo.replace(self.trace, 'd' * 32)])):
            with self.subTest(changes=changes):
                self.assertFalse(self.observed(valid, **changes))

    def test_reject_contradictory_http_attributes_and_service_prefix(self):
        for key, value in [('http.method', 'POST'), ('http.request.method', 'HEAD'),
                           ('http.route', '/other'), ('url.path', '/metrics'),
                           ('szl.service', 'rosie'), ('http.status_code', 503),
                           ('http.response.status_code', 400)]:
            attr = {'key': key, 'value': {'intValue' if isinstance(value, int) else 'stringValue': value}}
            with self.subTest(key=key):
                self.assertFalse(self.observed(self.payload(self.span(attributes=[attr]))))
        for name in ('GET /healthz', 'killinchu GET /healthz'):
            self.assertFalse(self.observed(self.payload(self.span(name=name), name='a11oy'),
                                           service='a11oy'))

    def test_metrics_prefix_does_not_relax_complete_collector_reads(self):
        import io
        from http.client import HTTPResponse
        from unittest.mock import Mock
        data = b'http_requests_total 3\n' + b'#' * 65536
        raw = b'HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n' % len(data) + data
        for metrics in (True, False):
            sock = Mock()
            sock.makefile.return_value = io.BytesIO(raw)
            response = HTTPResponse(sock)
            response.begin()
            with patch.object(observability.urllib.request, 'build_opener') as opener:
                opener.return_value.open.return_value = response
                status, text = observability._get('https://fixture.invalid', metrics=metrics)
            self.assertEqual(status, 200)
            self.assertEqual(len(text), 65536 if metrics else 0)
            self.assertEqual(observability.observed_counters(text)['http_requests_total'], metrics)


if __name__ == '__main__':
    unittest.main()

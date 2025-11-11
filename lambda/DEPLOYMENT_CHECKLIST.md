# Lambda Deployment Checklist

## Current Issue
The API is returning `{message: 'Internal server error'}` which suggests either:
1. The deployed Lambda code is outdated
2. API Gateway is modifying the error response
3. There's a runtime error before our error handler runs

## Pre-Deployment Checks

1. **Verify Lambda Function Code**
   - Make sure `lambda/index.js` is the latest version
   - Check that all error handling code is present
   - Verify AWS region is set explicitly (line 4-5)

2. **Package Lambda Function**
   ```bash
   cd lambda
   zip -r function.zip index.js node_modules/
   ```

3. **Deploy to AWS Lambda**
   - Upload the ZIP file to AWS Lambda
   - Or use AWS CLI: `aws lambda update-function-code --function-name YOUR_FUNCTION_NAME --zip-file fileb://function.zip`

4. **Verify Lambda Configuration**
   - Runtime: Node.js 18.x or 20.x
   - Handler: `index.handler`
   - Timeout: At least 30 seconds
   - Memory: At least 256 MB
   - Environment variables: None required (region is set in code)

5. **Verify IAM Permissions**
   The Lambda execution role needs:
   - `dynamodb:Query` on `SkyPocketFiles` table
   - `dynamodb:PutItem` on `SkyPocketFiles` table
   - `dynamodb:GetItem` on `SkyPocketFiles` table
   - `dynamodb:DeleteItem` on `SkyPocketFiles` table
   - `s3:PutObject` on `skypocket-demo-2024-unique` bucket
   - `s3:GetObject` on `skypocket-demo-2024-unique` bucket
   - `s3:DeleteObject` on `skypocket-demo-2024-unique` bucket

6. **Test Health Check Endpoint**
   After deployment, test: `GET https://pem6wmwcpc.execute-api.us-east-1.amazonaws.com/prod/health`
   This should return: `{"status":"ok","timestamp":"...","region":"us-east-1","bucket":"skypocket-demo-2024-unique","table":"SkyPocketFiles"}`

7. **Check CloudWatch Logs**
   - Go to AWS Console → Lambda → Your function → Monitor → View logs in CloudWatch
   - Look for logs starting with `=== Lambda Invocation Start ===`
   - Check for error logs with `=== Handler Error ===`

## Common Issues

### Issue: Generic error response
**Solution**: Check CloudWatch logs to see the actual error. The logs should show detailed error information.

### Issue: Timeout errors
**Solution**: Increase Lambda timeout to at least 30 seconds.

### Issue: Permission errors
**Solution**: Verify IAM role has all required permissions listed above.

### Issue: Region mismatch
**Solution**: The code now explicitly sets region to `us-east-1`. Verify your resources are in the same region.

### Issue: Table/Bucket not found
**Solution**: Verify table name is exactly `SkyPocketFiles` and bucket name is exactly `skypocket-demo-2024-unique`.

## Testing After Deployment

1. **Test Health Endpoint**
   ```bash
   curl https://pem6wmwcpc.execute-api.us-east-1.amazonaws.com/prod/health
   ```

2. **Test Files Endpoint** (should work but return empty array)
   ```bash
   curl -H "Authorization: test-user-id" https://pem6wmwcpc.execute-api.us-east-1.amazonaws.com/prod/files
   ```

3. **Check CloudWatch Logs**
   - Verify logs show the request being received
   - Check for any error messages
   - Verify error responses include full details

## Next Steps

If errors persist after deployment:
1. Check CloudWatch logs for detailed error messages
2. Verify all AWS resources exist and are accessible
3. Test with the health endpoint first to verify Lambda is working
4. Check API Gateway configuration and integration settings

